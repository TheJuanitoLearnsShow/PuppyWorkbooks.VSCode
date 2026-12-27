import * as fs from 'fs';
import * as path from 'path';
import {XMLParser} from 'fast-xml-parser';

type SchemaNode = Record<string, unknown>;

export interface XmlSchemaElement {
    name: string;
    typeName?: string;
    inlineType?: SchemaNode;
}

export interface XmlSchemaContext {
    model: XmlSchemaModel;
    element: XmlSchemaElement;
}

function asNode(value: unknown): SchemaNode | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value as SchemaNode
        : undefined;
}

function getNodes(node: SchemaNode, property: string): SchemaNode[] {
    const value = node[property];
    const values = Array.isArray(value) ? value : [value];
    return values.map(asNode).filter((child): child is SchemaNode => child !== undefined);
}

function getAttribute(node: SchemaNode, name: string): string | undefined {
    const value = node[`@_${name}`];
    return typeof value === 'string' ? value : undefined;
}

function stripNamespacePrefix(name: string): string {
    return name.slice(name.lastIndexOf(':') + 1);
}

function collectElementNames(node: unknown, names: Set<string>): void {
    const record = asNode(node);
    if (!record) {
        return;
    }

    for (const [property, value] of Object.entries(record)) {
        if (property === 'element') {
            const declarations = Array.isArray(value) ? value : [value];
            for (const declaration of declarations) {
                const element = asNode(declaration);
                const name = element && (getAttribute(element, 'name') ?? getAttribute(element, 'ref'));
                if (name) {
                    names.add(stripNamespacePrefix(name));
                }
            }
        }
        if (!property.startsWith('@_')) {
            if (Array.isArray(value)) {
                value.forEach(child => collectElementNames(child, names));
            } else {
                collectElementNames(value, names);
            }
        }
    }
}

export class XmlSchemaModel {
    private readonly rootElements = new Map<string, XmlSchemaElement>();
    private readonly elementTypes = new Map<string, SchemaNode>();
    private readonly knownElementNames = new Set<string>();
    private readonly childrenByType = new Map<string, XmlSchemaElement[]>();
    private readonly globalElements = new Map<string, XmlSchemaElement>();

    public constructor(schemaPath: string) {
        this.loadSchema(schemaPath, new Set<string>());
    }

    public getRootElement(name: string): XmlSchemaElement | undefined {
        return this.rootElements.get(name);
    }

    public getRootNames(): string[] {
        return [...this.rootElements.keys()];
    }

    public isKnownElement(name: string): boolean {
        return this.knownElementNames.has(name);
    }

    public getChildren(element: XmlSchemaElement): XmlSchemaElement[] {
        if (element.typeName) {
            const cachedChildren = this.childrenByType.get(element.typeName);
            if (cachedChildren) {
                return cachedChildren;
            }
        }

        const children = this.getChildrenForType(element.typeName, element.inlineType, new Set<string>());
        if (element.typeName) {
            this.childrenByType.set(element.typeName, children);
        }
        return children;
    }

    private loadSchema(schemaPath: string, visited: Set<string>): void {
        const resolvedPath = path.resolve(schemaPath);
        if (visited.has(resolvedPath)) {
            return;
        }
        visited.add(resolvedPath);

        const xml = fs.readFileSync(resolvedPath, 'utf8');
        const parser = new XMLParser({
            ignoreAttributes: false,
            attributeNamePrefix: '@_',
            removeNSPrefix: true
        });
        const parsed = asNode(parser.parse(xml));
        const schema = parsed && asNode(parsed.schema);
        if (!schema) {
            throw new Error(`Schema file does not contain an XSD schema: ${resolvedPath}`);
        }

        for (const include of getNodes(schema, 'include')) {
            const location = getAttribute(include, 'schemaLocation');
            if (location) {
                this.loadSchema(path.resolve(path.dirname(resolvedPath), location), visited);
            }
        }

        collectElementNames(schema, this.knownElementNames);
        for (const type of getNodes(schema, 'complexType')) {
            const name = getAttribute(type, 'name');
            if (name) {
                this.elementTypes.set(stripNamespacePrefix(name), type);
            }
        }

        for (const declaration of getNodes(schema, 'element')) {
            const element = this.createElement(declaration);
            if (element) {
                this.globalElements.set(element.name, element);
                this.rootElements.set(element.name, element);
            }
        }
    }

    private createElement(declaration: SchemaNode): XmlSchemaElement | undefined {
        const name = getAttribute(declaration, 'name') ?? getAttribute(declaration, 'ref');
        if (!name) {
            return undefined;
        }

        const normalizedName = stripNamespacePrefix(name);
        const reference = getAttribute(declaration, 'ref');
        if (reference) {
            const referencedElement = this.globalElements.get(stripNamespacePrefix(reference));
            if (referencedElement) {
                return referencedElement;
            }
        }

        const typeName = getAttribute(declaration, 'type');
        return {
            name: normalizedName,
            typeName: typeName ? stripNamespacePrefix(typeName) : undefined,
            inlineType: getNodes(declaration, 'complexType')[0]
        };
    }

    private getChildrenForType(
        typeName: string | undefined,
        inlineType: SchemaNode | undefined,
        visitingTypes: Set<string>
    ): XmlSchemaElement[] {
        if (!inlineType && (!typeName || visitingTypes.has(typeName))) {
            return [];
        }

        const type = inlineType ?? (typeName ? this.elementTypes.get(typeName) : undefined);
        if (!type) {
            return [];
        }

        const nextVisitingTypes = new Set(visitingTypes);
        if (typeName) {
            nextVisitingTypes.add(typeName);
        }

        const children: XmlSchemaElement[] = [];
        for (const complexContent of getNodes(type, 'complexContent')) {
            for (const extension of [...getNodes(complexContent, 'extension'), ...getNodes(complexContent, 'restriction')]) {
                const base = getAttribute(extension, 'base');
                if (base) {
                    children.push(...this.getChildrenForType(stripNamespacePrefix(base), undefined, nextVisitingTypes));
                }
                children.push(...this.getParticleElements(extension));
            }
        }
        children.push(...this.getParticleElements(type));

        const uniqueChildren = [...new Map(children.map(child => [child.name, child])).values()];
        return uniqueChildren;
    }

    private getParticleElements(container: SchemaNode): XmlSchemaElement[] {
        const elements: XmlSchemaElement[] = [];
        for (const particleName of ['sequence', 'choice', 'all', 'group']) {
            for (const particle of getNodes(container, particleName)) {
                this.collectParticleElements(particle, elements);
            }
        }
        return elements;
    }

    private collectParticleElements(particle: SchemaNode, elements: XmlSchemaElement[]): void {
        for (const [name, value] of Object.entries(particle)) {
            if (name.startsWith('@_')) {
                continue;
            }
            const children = Array.isArray(value) ? value.map(asNode).filter((child): child is SchemaNode => child !== undefined) : [asNode(value)].filter((child): child is SchemaNode => child !== undefined);
            if (name === 'element') {
                for (const child of children) {
                    const element = this.createElement(child);
                    if (element) {
                        elements.push(element);
                    }
                }
            } else if (['sequence', 'choice', 'all', 'group'].includes(name)) {
                children.forEach(child => this.collectParticleElements(child, elements));
            }
        }
    }
}

export class WorkbookXmlSchema {
    private readonly models: XmlSchemaModel[];

    public constructor(schemaDirectory: string) {
        this.models = [
            new XmlSchemaModel(path.join(schemaDirectory, 'Integration.xsd')),
            new XmlSchemaModel(path.join(schemaDirectory, 'Mapping.xsd'))
        ];
    }

    public getRootNames(): string[] {
        return this.models.flatMap(model => model.getRootNames());
    }

    public getRootElement(name: string): XmlSchemaContext | undefined {
        for (const model of this.models) {
            const element = model.getRootElement(name);
            if (element) {
                return {model, element};
            }
        }
        return undefined;
    }

    public getChildren(context: XmlSchemaContext): XmlSchemaElement[] {
        return context.model.getChildren(context.element);
    }

    public getChild(context: XmlSchemaContext, name: string): XmlSchemaContext | undefined {
        const element = this.getChildren(context).find(child => child.name === name);
        return element ? {model: context.model, element} : undefined;
    }

    public isKnownElement(context: XmlSchemaContext, name: string): boolean {
        return context.model.isKnownElement(name);
    }
}