import * as vscode from 'vscode';
import {execFile} from 'child_process';
import * as path from 'path';
import {getPowerFxFunction, POWERFX_FUNCTIONS, PowerFxFunction, PowerFxSignature} from './powerFxFunctions';
import {WorkbookXmlSchema, XmlSchemaContext} from './workbookXmlSchema';
import {registerWorksheetPreviewCommand} from './worksheetPreview';
import {registerRunWorksheetCommand} from './worksheetRunner';

interface XmlTag {
    name: string;
    start: number;
    end: number;
    isClosing: boolean;
    isSelfClosing: boolean;
}

export interface XmlValidationIssue {
    message: string;
    start: number;
    length: number;
}

interface CliResult {
    stdout: string;
    stderr: string;
}

class CliExecutionError extends Error {
    public constructor(message: string, public readonly stdout: string, public readonly stderr: string) {
        super(message);
    }
}

const workbookXmlSchema = new WorkbookXmlSchema(path.join(__dirname, 'schemas'));

function getXmlTags(xml: string): XmlTag[] {
    const tags: XmlTag[] = [];
    const tagPattern = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:]]>|$)|<\?[\s\S]*?(?:\?>|$)|<\/?([A-Za-z_][\w.-]*)(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?\s*\/?>/g;
    for (const match of xml.matchAll(tagPattern)) {
        const text = match[0];
        if (!match[1]) {
            continue;
        }
        tags.push({
            name: match[1],
            start: match.index ?? 0,
            end: (match.index ?? 0) + text.length,
            isClosing: text.startsWith('</'),
            isSelfClosing: /\/\s*>$/.test(text)
        });
    }
    return tags;
}

function getOpenElements(xml: string, offset: number): string[] {
    const openElements: string[] = [];
    for (const tag of getXmlTags(xml)) {
        if (tag.end > offset) {
            break;
        }
        if (tag.isClosing) {
            const index = openElements.lastIndexOf(tag.name);
            if (index >= 0) {
                openElements.splice(index);
            }
        } else if (!tag.isSelfClosing) {
            openElements.push(tag.name);
        }
    }
    return openElements;
}

export function isInsideFormula(xml: string, offset: number): boolean {
    return getPowerFxRegionAtOffset(xml, offset) === 'formula';
}

export function isInsidePowerFx(xml: string, offset: number): boolean {
    return getPowerFxRegionAtOffset(xml, offset) !== undefined;
}

function getPowerFxRegionAtOffset(xml: string, offset: number): 'formula' | 'variableValue' | undefined {
    const openElements: string[] = [];
    let insideComment = false;
    let insideMarkup = false;
    const tokenPattern = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:]]>|$)|<\?[\s\S]*?(?:\?>|$)|<\/?([A-Za-z_][\w.-]*)(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?\s*\/?>/g;
    for (const match of xml.matchAll(tokenPattern)) {
        const start = match.index ?? 0;
        if (start >= offset) {
            break;
        }
        const end = start + match[0].length;
        if (end > offset) {
            insideComment = match[0].startsWith('<!--');
            if (match[0].startsWith('<![CDATA[')) {
                insideMarkup = offset < start + '<![CDATA['.length || offset >= end - ']]>'.length;
            } else {
                insideMarkup = !insideComment;
            }
            break;
        }
        if (!match[1]) {
            continue;
        }
        const text = match[0];
        const name = match[1];
        if (text.startsWith('</')) {
            const index = openElements.lastIndexOf(name);
            if (index >= 0) {
                openElements.splice(index);
            }
        } else if (!/\/\s*>$/.test(text)) {
            openElements.push(name);
        }
    }

    if (insideComment || insideMarkup) {
        return undefined;
    }
    const currentElement = openElements.at(-1);
    const inWorksheet = openElements.some(element => element === 'Worksheet' || element === 'WorkSheet');
    if (!inWorksheet) {
        return undefined;
    }
    if (currentElement === 'Formula') {
        return 'formula';
    }
    const elementCount = openElements.length;
    if (currentElement === 'Value'
        && openElements[elementCount - 2] === 'Variable') {
        return 'variableValue';
    }
    return undefined;
}

export interface PowerFxFunctionCallContext {
    name: string;
    argumentIndex: number;
}

interface PowerFxCallFrame {
    delimiter: '(' | '[' | '{';
    functionName?: string;
    argumentIndex: number;
}

export function getPowerFxFunctionCallContext(text: string, offset: number): PowerFxFunctionCallContext | undefined {
    const frames: PowerFxCallFrame[] = [];
    let inString = false;
    let inQuotedIdentifier = false;
    let inLineComment = false;
    let inBlockComment = false;
    const content = text.slice(0, offset);

    for (let index = 0; index < content.length; index++) {
        const character = content[index];
        const nextCharacter = content[index + 1];
        if (inLineComment) {
            if (character === '\n' || character === '\r') {
                inLineComment = false;
            }
            continue;
        }
        if (inBlockComment) {
            if (character === '*' && nextCharacter === '/') {
                inBlockComment = false;
                index++;
            }
            continue;
        }
        if (inString) {
            if (character === '"' && nextCharacter === '"') {
                index++;
            } else if (character === '"') {
                inString = false;
            }
            continue;
        }
        if (inQuotedIdentifier) {
            if (character === "'" && nextCharacter === "'") {
                index++;
            } else if (character === "'") {
                inQuotedIdentifier = false;
            }
            continue;
        }
        if (character === '/' && nextCharacter === '/') {
            inLineComment = true;
            index++;
            continue;
        }
        if (character === '/' && nextCharacter === '*') {
            inBlockComment = true;
            index++;
            continue;
        }
        if (character === '"') {
            inString = true;
            continue;
        }
        if (character === "'") {
            inQuotedIdentifier = true;
            continue;
        }
        if (character === '(') {
            const functionName = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(content.slice(0, index))?.[1];
            frames.push({delimiter: character, functionName, argumentIndex: 0});
        } else if (character === '[' || character === '{') {
            frames.push({delimiter: character, argumentIndex: 0});
        } else if (character === ')' || character === ']' || character === '}') {
            const openingDelimiter = character === ')' ? '(' : character === ']' ? '[' : '{';
            for (let frameIndex = frames.length - 1; frameIndex >= 0; frameIndex--) {
                if (frames[frameIndex].delimiter === openingDelimiter) {
                    frames.splice(frameIndex);
                    break;
                }
            }
        } else if (character === ',' && frames.at(-1)?.delimiter === '(') {
            frames.at(-1)!.argumentIndex++;
        }
    }

    const callFrame = [...frames].reverse().find(frame => frame.delimiter === '(' && frame.functionName !== undefined);
    return callFrame?.functionName ? {name: callFrame.functionName, argumentIndex: callFrame.argumentIndex} : undefined;
}

function getPowerFxExpressionBeforeOffset(xml: string, offset: number): string | undefined {
    if (!getPowerFxRegionAtOffset(xml, offset)) {
        return undefined;
    }

    const openTags: XmlTag[] = [];
    for (const tag of getXmlTags(xml)) {
        if (tag.end > offset) {
            break;
        }
        if (tag.isClosing) {
            const index = openTags.map(openTag => openTag.name).lastIndexOf(tag.name);
            if (index >= 0) {
                openTags.splice(index);
            }
        } else if (!tag.isSelfClosing) {
            openTags.push(tag);
        }
    }

    const currentTag = openTags.at(-1);
    const parentTag = openTags.at(-2);
    const inFormula = currentTag?.name === 'Formula';
    const inVariableValue = currentTag?.name === 'Value' && parentTag?.name === 'Variable';
    if ((!inFormula && !inVariableValue) || !currentTag) {
        return undefined;
    }

    const content = xml.slice(currentTag.end, offset);
    return content.replace(/<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|&(#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
        (match, cdataContent: string | undefined, entity: string | undefined) => {
            if (entity === undefined) {
                return cdataContent ?? match;
            }
            if (entity.startsWith('#')) {
                const codePoint = entity.startsWith('#x')
                    ? Number.parseInt(entity.slice(2), 16)
                    : Number.parseInt(entity.slice(1), 10);
                if (codePoint <= 0x10ffff) {
                    try {
                        return String.fromCodePoint(codePoint);
                    } catch {
                        return match;
                    }
                }
                return match;
            }
            return {
                amp: '&',
                lt: '<',
                gt: '>',
                quot: '"',
                apos: "'"
            }[entity] ?? match;
        });
}

export function getAllowedChildren(xml: string, offset: number): readonly string[] | undefined {
    const beforeCursor = xml.slice(0, offset);
    const incompleteTag = /<([A-Za-z_]?[\w.-]*)$/.exec(beforeCursor);
    if (!incompleteTag || beforeCursor.endsWith('</')) {
        return undefined;
    }
    const openElements = getOpenElements(xml, incompleteTag.index);
    if (openElements.length === 0) {
        return workbookXmlSchema.getRootNames();
    }
    const parent = resolveSchemaContext(openElements);
    return parent ? workbookXmlSchema.getChildren(parent).map(element => element.name) : undefined;
}

function resolveSchemaContext(elementNames: string[]): XmlSchemaContext | undefined {
    const [rootName, ...children] = elementNames;
    if (!rootName) {
        return undefined;
    }

    let context = workbookXmlSchema.getRootElement(rootName);
    for (const childName of children) {
        if (!context) {
            return undefined;
        }
        context = workbookXmlSchema.getChild(context, childName);
    }
    return context;
}

export function validateXmlNodes(xml: string): XmlValidationIssue[] {
    const issues: XmlValidationIssue[] = [];
    const openElements: {name: string; context?: XmlSchemaContext}[] = [];
    for (const tag of getXmlTags(xml)) {
        if (tag.isClosing) {
            const index = openElements.map(element => element.name).lastIndexOf(tag.name);
            if (index >= 0) {
                openElements.splice(index);
            }
            continue;
        }

        const parent = openElements.at(-1);
        let context: XmlSchemaContext | undefined;
        if (!parent) {
            context = workbookXmlSchema.getRootElement(tag.name);
        } else if (parent.context) {
            context = workbookXmlSchema.getChild(parent.context, tag.name);
            if (!context) {
                const isKnown = workbookXmlSchema.isKnownElement(parent.context, tag.name);
                issues.push({
                    message: isKnown
                        ? `<${tag.name}> is not allowed inside <${parent.name}>.`
                        : `Unknown workbook XML element <${tag.name}>.`,
                    start: tag.start + 1,
                    length: tag.name.length
                });
            }
        }

        if (!tag.isSelfClosing) {
            openElements.push({name: tag.name, context});
        }
    }
    return issues;
}

function getTextBetweenFirstAndLastBrace(str: string): string {
    const firstIndex = str.indexOf('{');
    const lastIndex = str.lastIndexOf('}'); // Note: you want the last `}`

    // If either is not found, return empty string
    if (firstIndex === -1 || lastIndex === -1) {
        return '';
    }

    // Extract substring from first `{` to last `}`
    return str.substring(firstIndex, lastIndex + 1);
}

export function formatCliJson(stdout: string): string | undefined {
    try {
        const jsonContent = getTextBetweenFirstAndLastBrace(stdout);
        return JSON.stringify(JSON.parse(jsonContent), undefined, 2);
    } catch {
        return undefined;
    }
}

function executeWorksheet(fileName: string): Promise<CliResult> {
    return new Promise((resolve, reject) => {
        execFile('PuppyWorkbooks.CLI.exe', [fileName], {
            cwd: path.dirname(fileName),
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024
        }, (error, stdout, stderr) => {
            if (error) {
                reject(new CliExecutionError(error.message, stdout, stderr));
                return;
            }
            resolve({stdout, stderr});
        });
    });
}

function isWorksheetDocument(document: vscode.TextDocument): boolean {
    if (document.languageId !== 'xml' || document.uri.scheme !== 'file') {
        return false;
    }
    const firstTag = getXmlTags(document.getText()).find(tag => !tag.isClosing);
    return firstTag?.name === 'Worksheet'
        || firstTag?.name === 'WorkSheet'
        || firstTag?.name === 'Integration';
}

function getDiagnosticRange(document: vscode.TextDocument): vscode.Range {
    const firstLine = document.lineAt(0);
    return new vscode.Range(firstLine.range.start, firstLine.range.start.translate(0, Math.max(firstLine.text.length, 1)));
}

function createElementCompletion(name: string): vscode.CompletionItem {
    const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Class);
    item.insertText = new vscode.SnippetString(`${name}>$0</${name}>`);
    item.detail = 'Puppy workbook XML element';
    return item;
}

export function createPowerFxCompletion(powerFxFunction: PowerFxFunction): vscode.CompletionItem {
    const item = new vscode.CompletionItem(powerFxFunction.name, vscode.CompletionItemKind.Function);
    const parameters = powerFxFunction.signatures[0].parameters;
    const requiredParameters = parameters.filter(parameter => !parameter.optional);
    const argumentsText = requiredParameters.map((parameter, index) => '$' + '{' + (index + 1) + ':' + parameter.name + '}').join(', ');
    item.insertText = new vscode.SnippetString(`${powerFxFunction.name}(${argumentsText}$0)`);
    item.detail = 'Power Fx function';
    item.documentation = `Power Fx function from the PAC CLI formula reference. Signature: ${getSignatureLabel(powerFxFunction.name, powerFxFunction.signatures[0])}`;
    item.command = {command: 'editor.action.triggerParameterHints', title: 'Trigger parameter hints'};
    return item;
}

function getSignatureLabel(name: string, signature: PowerFxSignature): string {
    return `${name}(${signature.parameters.map(parameter => `${parameter.name}${parameter.optional ? '?' : ''}${parameter.variadic ? '…' : ''}`).join(', ')})`;
}

export function activate(context: vscode.ExtensionContext): void {
    const diagnostics = vscode.languages.createDiagnosticCollection('puppyWorkbookXml');
    const cliDiagnostics = vscode.languages.createDiagnosticCollection('puppyWorkbookCli');
    const outputChannel = vscode.window.createOutputChannel('Puppy Workbooks CLI');
    context.subscriptions.push(diagnostics, cliDiagnostics, outputChannel);

    const updateDiagnostics = (document: vscode.TextDocument): void => {
        if (document.languageId !== 'xml') {
            return;
        }
        const xml = document.getText();
        const documentDiagnostics = validateXmlNodes(xml).map(issue => new vscode.Diagnostic(
            new vscode.Range(document.positionAt(issue.start), document.positionAt(issue.start + issue.length)),
            issue.message,
            vscode.DiagnosticSeverity.Error
        ));
        diagnostics.set(document.uri, documentDiagnostics);
    };

    context.subscriptions.push(
        vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
        vscode.workspace.onDidChangeTextDocument(event => {
            updateDiagnostics(event.document);
            cliDiagnostics.delete(event.document.uri);
        }),
        vscode.workspace.onDidCloseTextDocument(document => {
            diagnostics.delete(document.uri);
            cliDiagnostics.delete(document.uri);
        }),
        vscode.languages.registerCompletionItemProvider(
            {language: 'xml'},
            {
                provideCompletionItems(document, position): vscode.CompletionItem[] | undefined {
                    const xml = document.getText();
                    const offset = document.offsetAt(position);
                    if (isInsidePowerFx(xml, offset)) {
                        return POWERFX_FUNCTIONS.map(createPowerFxCompletion);
                    }
                    return getAllowedChildren(xml, offset)?.map(createElementCompletion);
                }
            },
            '<', '.', '('
        ),
        vscode.languages.registerSignatureHelpProvider(
            {language: 'xml'},
            {
                provideSignatureHelp(document, position): vscode.SignatureHelp | undefined {
                    const xml = document.getText();
                    const offset = document.offsetAt(position);
                    if (!isInsidePowerFx(xml, offset)) {
                        return undefined;
                    }
                    const expression = getPowerFxExpressionBeforeOffset(xml, offset);
                    const callContext = expression ? getPowerFxFunctionCallContext(expression, expression.length) : undefined;
                    const powerFxFunction = callContext ? getPowerFxFunction(callContext.name) : undefined;
                    if (!callContext || !powerFxFunction) {
                        return undefined;
                    }
                    const signatureHelp = new vscode.SignatureHelp();
                    signatureHelp.signatures = powerFxFunction.signatures.map(signature => {
                        const information = new vscode.SignatureInformation(getSignatureLabel(powerFxFunction.name, signature));
                        information.parameters = signature.parameters.map(parameter => new vscode.ParameterInformation(
                            `${parameter.name}${parameter.optional ? '?' : ''}${parameter.variadic ? '…' : ''}`,
                            parameter.description
                        ));
                        return information;
                    });
                    const signatureIndex = powerFxFunction.signatures.findIndex(signature => {
                        const lastParameter = signature.parameters.at(-1);
                        return callContext.argumentIndex < signature.parameters.length || lastParameter?.variadic;
                    });
                    signatureHelp.activeSignature = signatureIndex >= 0 ? signatureIndex : powerFxFunction.signatures.length - 1;
                    const activeParameters = powerFxFunction.signatures[signatureHelp.activeSignature].parameters;
                    signatureHelp.activeParameter = activeParameters.length > 0
                        ? Math.min(callContext.argumentIndex, activeParameters.length - 1)
                        : 0;
                    return signatureHelp;
                }
            },
            {triggerCharacters: ['(', ','], retriggerCharacters: [',']}
        ),
        registerRunWorksheetCommand({
            cliDiagnostics,
            executeWorksheet,
            formatCliJson,
            getDiagnosticRange,
            isWorksheetDocument,
            outputChannel,
            toCliErrorMessage: error => error instanceof CliExecutionError ? error.stderr || error.message : String(error)
        }),
        registerWorksheetPreviewCommand(context, {
            cliDiagnostics,
            executeWorksheet,
            formatCliJson,
            getDiagnosticRange,
            isWorksheetDocument,
            toCliErrorMessage: error => error instanceof CliExecutionError ? error.stderr || error.message : String(error)
        })
    );

    vscode.workspace.textDocuments.forEach(updateDiagnostics);
}

export function deactivate(): void {
}
