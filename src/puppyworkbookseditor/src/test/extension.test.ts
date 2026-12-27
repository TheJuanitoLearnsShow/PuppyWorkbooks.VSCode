import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
import * as vscode from 'vscode';
import {
    createPowerFxCompletion,
    formatCliJson,
    getAllowedChildren,
    getPowerFxFunctionCallContext,
    isInsideFormula,
    isInsidePowerFx,
    validateXmlNodes
} from '../extension';
import {getPowerFxFunction, POWERFX_FUNCTIONS} from '../powerFxFunctions';
import {getWorksheetPreviewData} from '../worksheetPreview';

suite('Extension Test Suite', () => {
    vscode.window.showInformationMessage('Start all tests.');

    test('Sample test', () => {
        assert.strictEqual(-1, [1, 2, 3].indexOf(5));
        assert.strictEqual(-1, [1, 2, 3].indexOf(0));
    });

    test('offers only children valid for the current workbook node', () => {
        const xml = '<Integration><Steps><';
        assert.deepStrictEqual(getAllowedChildren(xml, xml.length), [
            'CsvInput', 'JsonInput', 'XmlInput', 'FileSystemInput', 'ServiceBusInput', 'RunIntegration', 'Map', 'Filter',
            'Reduce', 'Sort', 'Switch', 'CsvOutput', 'JsonOutput', 'XmlOutput', 'SqlProvider', 'HttpProvider', 'MemoryProvider'
        ]);
    });

    test('offers standalone worksheet children from the included worksheet schema', () => {
        const xml = '<WorkSheet><';
        assert.deepStrictEqual(getAllowedChildren(xml, xml.length), ['Name', 'Comments', 'Variables', 'Cells', 'TestScenarios']);
        const scenarioXml = '<WorkSheet><TestScenarios><TestScenario><ExpectedCells><Cell><';
        assert.deepStrictEqual(getAllowedChildren(scenarioXml, scenarioXml.length), ['Name', 'Value']);
    });

    test('offers different worksheet children in an integration step context', () => {
        const xml = '<Integration><Steps><Map><Worksheet><';
        assert.deepStrictEqual(getAllowedChildren(xml, xml.length), ['Name', 'Variables', 'Cells', 'TestScenarios', 'FilePath']);
    });

    test('offers current providers and nested branch steps from their schema types', () => {
        const providerXml = '<Integration><Steps><ServiceBusInput><';
        const branchXml = '<Integration><Steps><Switch><Branch><';
        const providerChildren = getAllowedChildren(providerXml, providerXml.length);
        const branchChildren = getAllowedChildren(branchXml, branchXml.length);
        assert.ok(providerChildren?.includes('MockDataSources'));
        assert.ok(branchChildren?.includes('HttpProvider'));
        assert.ok(branchChildren?.includes('MemoryProvider'));
        assert.ok(!branchChildren?.includes('IOInput'));
    });

    test('includes inherited schema children for provider steps', () => {
        const xml = '<Integration><Steps><CsvInput><';
        assert.deepStrictEqual(getAllowedChildren(xml, xml.length), ['MockCsv', 'MockData', 'MockDataSources', 'Mocks']);
    });

    test('recognizes Formula content', () => {
        const xml = '<WorkSheet><Cells><WorkCell><Formula>Value(InputRecord.Amount)</Formula></WorkCell></Cells></WorkSheet>';
        assert.strictEqual(isInsideFormula(xml, xml.indexOf('Value')), true);
        assert.strictEqual(isInsideFormula(xml, xml.indexOf('</Formula>')), true);
        assert.strictEqual(isInsideFormula(xml, xml.indexOf('<Formula>')), false);
    });

    test('recognizes Formula text with attributes and CDATA in a worksheet', () => {
        const xml = '<Worksheet><Cells><WorkCell><Formula title="expression"><![CDATA[Sum(1, 2)]]></Formula></WorkCell></Cells></Worksheet>';
        assert.strictEqual(isInsideFormula(xml, xml.indexOf('Sum')), true);
        assert.strictEqual(isInsidePowerFx(xml, xml.indexOf('CDATA')), false);
    });

    test('recognizes only Value content of a worksheet Variable as Power Fx', () => {
        const xml = '<Worksheet><Variable><Key>threshold</Key><Value>Sum(1, 2)</Value></Variable></Worksheet>';
        assert.strictEqual(isInsidePowerFx(xml, xml.indexOf('Sum')), true);
        assert.strictEqual(isInsidePowerFx(xml, xml.indexOf('</Value>')), true);
        assert.strictEqual(isInsideFormula(xml, xml.indexOf('Sum')), false);
        const wrappedXml = '<Worksheet><Variables><Variable><Value>Sum(1, 2)</Value></Variable></Variables></Worksheet>';
        assert.strictEqual(isInsidePowerFx(wrappedXml, wrappedXml.indexOf('Sum')), true);
        assert.strictEqual(isInsidePowerFx('<Worksheet><Value>Plain text</Value></Worksheet>', 20), false);
        assert.strictEqual(isInsidePowerFx('<Worksheet><Variable><Value>Plain text</Value></Variable></Worksheet>', 30), true);
    });

    test('does not treat XML comments as Power Fx elements', () => {
        const xml = '<Worksheet><!-- <Formula>not a formula</Formula> --><Variables><Variable><Value>Sum(1, 2)</Value></Variable></Variables></Worksheet>';
        assert.strictEqual(isInsidePowerFx(xml, xml.indexOf('not a formula')), false);
        assert.strictEqual(isInsidePowerFx(xml, xml.indexOf('Sum')), true);
    });

    test('tracks nested Power Fx function calls and ignores commas in strings', () => {
        const expression = 'If(Sum(1, 2) > 0, Concatenate("a,b", "c"), 0';
        assert.deepStrictEqual(getPowerFxFunctionCallContext(expression, expression.length), {
            name: 'If',
            argumentIndex: 2
        });
        const nestedExpression = 'With({Value: 1}, Sum(1, 2), Max(';
        assert.deepStrictEqual(getPowerFxFunctionCallContext(nestedExpression, nestedExpression.length), {
            name: 'Max',
            argumentIndex: 0
        });
    });

    test('provides the PAC CLI function catalog and parameter metadata', () => {
        assert.strictEqual(POWERFX_FUNCTIONS.length, 147);
        assert.ok(getPowerFxFunction('ParseJSON'));
        assert.deepStrictEqual(getPowerFxFunction('Blank')?.signatures[0].parameters, []);
        assert.strictEqual(getPowerFxFunction('DateAdd')?.signatures[0].parameters[2].name, 'TimeUnit');
        assert.strictEqual(getPowerFxFunction('DateAdd')?.signatures[0].parameters[2].optional, true);
        assert.strictEqual(getPowerFxFunction('Sum')?.signatures[0].parameters[1].name, 'NumericFormula');
    });

    test('provides function snippets and parameter help inside worksheet Power Fx', async () => {
        const extension = vscode.extensions.getExtension('juanito.puppyworkbookseditor');
        assert.ok(extension);
        await extension.activate();
        const xml = '<Worksheet><Formula>Sum(1, </Formula><Variable><Value>Abs</Value></Variable></Worksheet>';
        const document = await vscode.workspace.openTextDocument({language: 'xml', content: xml});
        const formulaPosition = document.positionAt(xml.indexOf('Sum') + 3);
        const formulaCompletions = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider', document.uri, formulaPosition
        );
        assert.ok(formulaCompletions.items.some(item => item.label === 'Sum'));
        const sumFunction = getPowerFxFunction('Sum');
        assert.ok(sumFunction);
        const sumCompletion = createPowerFxCompletion(sumFunction);
        const sumInsertText = sumCompletion.insertText;
        assert.ok(sumInsertText instanceof vscode.SnippetString);
        assert.strictEqual(sumInsertText.value, 'Sum(${1:Table}, ${2:NumericFormula}$0)');
        assert.strictEqual(sumCompletion.command?.command, 'editor.action.triggerParameterHints');

        const signaturePosition = document.positionAt(xml.indexOf('Sum(1, ') + 'Sum(1, '.length);
        const signatureHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, signaturePosition, ','
        );
        assert.strictEqual(signatureHelp?.activeParameter, 1);
        assert.strictEqual(signatureHelp?.signatures[0].label, 'Sum(Table, NumericFormula)');

        const valuePosition = document.positionAt(xml.indexOf('Abs') + 1);
        const valueCompletions = await vscode.commands.executeCommand<vscode.CompletionList>(
            'vscode.executeCompletionItemProvider', document.uri, valuePosition
        );
        assert.ok(valueCompletions.items.some(item => item.label === 'Abs'));
    });

    test('provides documented signature help for the active worksheet expression', async () => {
        const extension = vscode.extensions.getExtension('juanito.puppyworkbookseditor');
        assert.ok(extension);
        await extension.activate();

        const xml = '<Worksheet><Formula>Sum(1, </Formula><Formula>42</Formula><Formula>suM(1, </Formula>'
            + '<Formula><![CDATA[If(true, "one,two", ]]></Formula>'
            + '<Formula>If(true, &quot;one,two&quot;, </Formula></Worksheet>';
        const document = await vscode.workspace.openTextDocument({language: 'xml', content: xml});

        const unrelatedPosition = document.positionAt(xml.indexOf('42') + 2);
        const unrelatedHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, unrelatedPosition
        );
        assert.strictEqual(unrelatedHelp, undefined);

        const firstArgumentPosition = document.positionAt(xml.indexOf('suM(') + 'suM('.length);
        const firstArgumentHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, firstArgumentPosition, '('
        );
        assert.strictEqual(firstArgumentHelp?.activeParameter, 0);
        assert.strictEqual(firstArgumentHelp?.signatures[0].label, 'Sum(Table, NumericFormula)');
        assert.strictEqual(firstArgumentHelp?.signatures[0].parameters[0].documentation,
            'Table to operate on.');

        const cdataPosition = document.positionAt(xml.indexOf('</Formula>', xml.indexOf('<![CDATA[')));
        const cdataHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, cdataPosition, ','
        );
        assert.strictEqual(cdataHelp?.activeParameter, 2);
        assert.strictEqual(cdataHelp?.signatures[0].label, 'If(Condition, ThenResult, DefaultResult?)');
        assert.strictEqual(cdataHelp?.signatures[0].parameters[2].documentation,
            'The value to return if no condition evaluates to true. If you omit this argument, the function returns blank.');

        const encodedPosition = document.positionAt(xml.indexOf('</Formula>', xml.lastIndexOf('&quot;')));
        const encodedHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, encodedPosition, ','
        );
        assert.strictEqual(encodedHelp?.activeParameter, 2);
        assert.strictEqual(encodedHelp?.signatures[0].label, 'If(Condition, ThenResult, DefaultResult?)');
    });

    test('offers signature help in variable values but not unrelated XML text', async () => {
        const extension = vscode.extensions.getExtension('juanito.puppyworkbookseditor');
        assert.ok(extension);
        await extension.activate();

        const xml = '<Worksheet><Comments>Sum(1, </Comments><Variable><Value>Sum(1, </Value></Variable></Worksheet>';
        const document = await vscode.workspace.openTextDocument({language: 'xml', content: xml});
        const commentsPosition = document.positionAt(xml.indexOf('</Comments>'));
        const commentsHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, commentsPosition, ','
        );
        assert.strictEqual(commentsHelp, undefined);

        const valuePosition = document.positionAt(xml.indexOf('</Value>'));
        const valueHelp = await vscode.commands.executeCommand<vscode.SignatureHelp>(
            'vscode.executeSignatureHelpProvider', document.uri, valuePosition, ','
        );
        assert.strictEqual(valueHelp?.signatures[0].label, 'Sum(Table, NumericFormula)');
    });

    test('keeps worksheet value injection and function tokenization in the grammars', () => {
        const grammarDirectory = path.resolve(__dirname, '../../syntaxes');
        const xmlGrammar = JSON.parse(fs.readFileSync(path.join(grammarDirectory, 'xml.tmLanguage.json'), 'utf8'));
        const powerFxGrammar = JSON.parse(fs.readFileSync(path.join(grammarDirectory, 'powerfx.tmLanguage.json'), 'utf8'));
        assert.strictEqual(xmlGrammar.repository.variableValue.contentName, 'source.powerfx');
        const functionPattern = new RegExp(powerFxGrammar.repository.functions.patterns[0].match.replace(/^\(\?i\)/, ''), 'i');
        for (const powerFxFunction of POWERFX_FUNCTIONS) {
            assert.ok(functionPattern.test(`${powerFxFunction.name}(`), `${powerFxFunction.name} is missing from the TextMate grammar`);
        }
    });

    test('reports unknown and invalid child elements', () => {
        const issues = validateXmlNodes('<Integration><Name>Invalid</Name><Steps><Unknown /></Steps></Integration>');
        assert.strictEqual(issues.length, 2);
        assert.match(issues[0].message, /not allowed/);
        assert.match(issues[1].message, /Unknown/);
    });

    test('does not validate unrelated XML documents or cascade through unknown parents', () => {
        assert.deepStrictEqual(validateXmlNodes('<configuration><Name>Example</Name></configuration>'), []);
        const issues = validateXmlNodes('<Integration><Unknown><Name /></Unknown></Integration>');
        assert.strictEqual(issues.length, 1);
        assert.match(issues[0].message, /Unknown/);
    });

    test('formats JSON emitted by the worksheet CLI', () => {
        assert.strictEqual(formatCliJson('{"total":3,"names":["Ada"]}'), '{\n  "total": 3,\n  "names": [\n    "Ada"\n  ]\n}');
        assert.strictEqual(formatCliJson('not json'), undefined);
    });

    test('extracts cells from the first result item for worksheet preview', () => {
        const parsed = {
            results: [
                {
                    name: 'Map',
                    cells: [
                        {cellName: 'AgeMultier', cellId: 0, output: '3'},
                        {cellName: 'Name', cellId: 1, output: 'Sample'}
                    ]
                }
            ]
        };
        assert.deepStrictEqual(getWorksheetPreviewData(parsed), [
            {cellName: 'AgeMultier', cellId: 0, output: '3'},
            {cellName: 'Name', cellId: 1, output: 'Sample'}
        ]);
    });

    test('returns original parsed data if results or cells are not present', () => {
        const parsed = {total: 3};
        assert.deepStrictEqual(getWorksheetPreviewData(parsed), {total: 3});
        assert.deepStrictEqual(getWorksheetPreviewData(null), null);
        assert.deepStrictEqual(getWorksheetPreviewData({results: []}), {results: []});
    });
});
