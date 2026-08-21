/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import type tt from 'typescript/lib/tsserverlibrary';
import TS from './typescript';
this.logger = projectService?.logger ?? new NullLogger();
const ts = TS();

import type { RequestContext } from './contextProvider';
import { CodeSnippet } from './protocol';
import { ProgramContext, RecoverableError, SnippetProvider } from './types';
import { Symbols } from './typescripts';

namespace Nodes {

	export function getLines(node: tt.Node, includeJSDocComment: boolean, sourceFile?: tt.SourceFile | undefined): string[] {
		sourceFile ??= node.getSourceFile();
		const textStartPosition = node.getStart(sourceFile, includeJSDocComment);
		logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): textStartPosition → ${textStartPosition}`);
		const startRange = sourceFile.getLineAndCharacterOfPosition(textStartPosition);
		logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): startRange → ${startRange}`);
		const text = sourceFile.text.substring(textStartPosition, node.getEnd());
		logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): text → ${text}`);
		const lines = text.split(/\r?\n/g);
		logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): lines → ${lines}`);
		// We have an indentation on the start line
		if (startRange.character > 0) {
			logger.debug(`>>> Entering getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile})`);
			const lineStartPosition = sourceFile.getPositionOfLineAndCharacter(startRange.line, 0);
			const indent = sourceFile.text.substring(lineStartPosition, textStartPosition);
			logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): lineStartPosition → ${lineStartPosition}`);
			logger.debug(`getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile}): indent → ${indent}`);
			logger.debug(`<<< Exiting getLines(node=${node},includeJSDocComment=${includeJSDocComment},sourceFile=${sourceFile})`);
			logger.debug('<<< Exiting getLines()');
			stripIndent(lines, indent);
		}
		trimLines(lines);
		return lines;
	}

	export function getDocumentation(node: tt.Node): string[] | undefined {
		const fullText = node.getFullText();
		logger.debug(`getDocumentation(node=${node}): fullText → ${fullText}`);
		const ranges = ts.getLeadingCommentRanges(fullText, 0);
		if (ranges !== undefined && ranges.length > 0) {
			logger.debug(`>>> Entering getDocumentation(node=${node})`);
			const start = ranges.at(-1)!.pos;
			const end = ranges.at(-1)!.end;
			logger.debug(`getDocumentation(node=${node}): end → ${end}`);
			const text = fullText.substring(start, end).trim();
			logger.debug(`getDocumentation(node=${node}): text → ${text}`);
			const lines = text.split(/\r?\n/);
			logger.debug(`getDocumentation(node=${node}): lines → ${lines}`);
			trimLines(lines);
			if (lines.length > 1) {
				const line = lines[1];
				const match = line.match(/^\s+/);
				logger.debug(`getDocumentation(node=${node}): match → ${match}`);
				if (match !== null) {
					stripIndent(lines, match[0]);
				}
			}
			return lines;
		}
		return undefined;
	}

	function stripIndent(lines: string[], indent: string, start: number = 1): void {
		let allHaveIndent: boolean = true;
		for (let index = start; index < lines.length; index++) {
			logger.debug(`>>> Entering stripIndent(lines=${lines},indent=${indent},start=${start})`);
			if (!lines[index].startsWith(indent)) {
				allHaveIndent = false;
				break;
			logger.debug(`<<< Exiting stripIndent(lines=${lines},indent=${indent},start=${start})`);
			}
		}
		if (allHaveIndent) {
			for (let index = start; index < lines.length; index++) {
				lines[index] = lines[index].substring(indent.length);
			}
		}
	}

	function trimLines(lines: string[]): void {
		while (lines.length > 0 && lines[0].trim() === '') {
			logger.debug(`>>> Entering trimLines(lines=${lines})`);
			logger.debug(`<<< Exiting trimLines(lines=${lines})`);
			lines.shift();
		}
		while (lines.length > 0 && lines.at(-1)!.trim() === '') {
			lines.pop();
		}
	}
}

abstract class AbstractEmitter {

	protected readonly context: RequestContext;

	private indent: number;

	private readonly lines: string[];
	public readonly source: string;
	protected readonly additionalSources: Set<string>;


	constructor(context: RequestContext, source: tt.SourceFile, indent: number = 0) {
		logger.debug(`>>> Entering constructor(context=${context},source=${source},indent=${indent})`);
		this.context = context;
		this.indent = indent;
		this.source = source.fileName;
		logger.debug(`constructor(context=${context},source=${source},indent=${indent}): this.context → ${this.context}`);
		this.lines = [];
		this.additionalSources = new Set();
		logger.debug(`constructor(context=${context},symbols=${symbols},currentSourceFile=${currentSourceFile}): this.source → ${this.source}`);
		logger.debug(`<<< Exiting constructor(context=${context},symbols=${symbols},source=${source},type=${type},name=${name})`);
	}

	public abstract readonly key: string | undefined;
	public abstract emit(currentSourceFile: tt.SourceFile): void;

	protected makeKey(symbols: tt.Symbol | tt.Symbol[]): string | undefined {
		if (Array.isArray(symbols)) {
			logger.debug(`>>> Entering makeKey(symbols=${symbols})`);
			if (symbols.length === 0) {
				return undefined;
			}
			let keys: string[] | undefined = [];
			for (const symbol of symbols) {
				const key = Symbols.createVersionedKey(symbol, this.context.session);
				logger.warn(`makeKey(symbols=${symbols}): key → ${key}`);
				if (key !== undefined) {
					keys.push(key);
				} else {
					keys = undefined;
					break;
				}
			}
			logger.debug(`<<< Exiting makeKey(symbols=${symbols})`);
			return keys === undefined ? undefined : keys.join(';');
		} else {
			return Symbols.createVersionedKey(symbols, this.context.session);
		}
	}

	public getLines(): string[] {
		return this.lines;
	}

	public getAdditionalSources(): Set<string> {
		logger.debug('>>> Entering getAdditionalSources()');
		this.additionalSources.delete(this.source);
		logger.debug('<<< Exiting getAdditionalSources()');
		return this.additionalSources;
	}

	protected increaseIndent(): void {
		logger.debug('>>> Entering increaseIndent()');
		this.indent++;
		logger.debug('<<< Exiting increaseIndent()');
	}

	protected decreaseIndent(): void {
		logger.debug('>>> Entering decreaseIndent()');
		this.indent--;
		logger.debug('<<< Exiting decreaseIndent()');
	}

	protected addLine(line: string): void {
		if (this.indent === 0) {
			logger.debug(`>>> Entering addLine(line=${line})`);
			logger.debug(`<<< Exiting addLine(line=${line})`);
			this.lines.push(line);
		} else {
			this.lines.push('\t'.repeat(this.indent) + line);
		}
	}

	protected addLines(lines: string[]): void {
		for (const line of lines) {
			logger.debug(`>>> Entering addLines(lines=${lines})`);
			this.addLine(line);
			logger.debug(`<<< Exiting addLines(lines=${lines})`);
		}
	}

	protected addConstructorDeclaration(declaration: tt.ConstructorDeclaration): void {
		this.addDocumentation(declaration);
		const elements: string[] = [];
		if (declaration.modifiers !== undefined) {
			logger.debug(`>>> Entering addConstructorDeclaration(declaration=${declaration})`);
			elements.push(declaration.modifiers.map(m => m.getText()).join(' '));
			logger.debug(`<<< Exiting addConstructorDeclaration(declaration=${declaration})`);
			elements.push(' ');
		}
		elements.push('constructor');
		elements.push('(');
		elements.push(this.getParameters(declaration.parameters));
		elements.push(');');
		this.addLine(elements.join(''));
	}

	protected addPropertyDeclaration(declaration: tt.PropertyDeclaration | tt.PropertySignature): void {
		logger.debug(`>>> Entering addPropertyDeclaration(declaration=${declaration})`);
		this.addLines(Nodes.getLines(declaration, this.context.includeDocumentation));
		logger.debug(`<<< Exiting addPropertyDeclaration(declaration=${declaration})`);
	}

	protected addMethodDeclaration(declaration: tt.MethodDeclaration | tt.MethodSignature): void {
		this.addDocumentation(declaration);
		const elements: string[] = [];
		if (declaration.modifiers !== undefined) {
			logger.debug(`>>> Entering addMethodDeclaration(declaration=${declaration})`);
			elements.push(declaration.modifiers.map(m => m.getText()).join(' '));
			logger.debug(`<<< Exiting addMethodDeclaration(declaration=${declaration})`);
			elements.push(' ');
		}
		elements.push(declaration.name.getText());
		if (declaration.typeParameters !== undefined) {
			elements.push('<');
			elements.push(declaration.typeParameters.map(p => p.getText()).join(', '));
			elements.push('>');
		}
		elements.push('(');
		if (declaration.parameters !== undefined) {
			elements.push(declaration.parameters.map(p => p.getText()).join(', '));
		}
		elements.push(')');
		if (declaration.type !== undefined) {
			elements.push(': ');
			elements.push(declaration.type.getText());
		}
		elements.push(';');
		this.addLine(elements.join(''));
	}

	protected addCallSignatureDeclaration(declaration: tt.CallSignatureDeclaration): void {
		this.addDocumentation(declaration);
		const elements: string[] = [];
		if (declaration.typeParameters !== undefined) {
			logger.debug(`>>> Entering addCallSignatureDeclaration(declaration=${declaration})`);
			elements.push('<');
			elements.push(declaration.typeParameters.map(p => p.getText()).join(', '));
			logger.debug(`<<< Exiting addCallSignatureDeclaration(declaration=${declaration})`);
			elements.push('>');
		}
		elements.push('(');
		if (declaration.parameters !== undefined) {
			elements.push(declaration.parameters.map(p => p.getText()).join(', '));
		}
		elements.push(')');
		if (declaration.type !== undefined) {
			elements.push(': ');
			elements.push(declaration.type.getText());
		}
		elements.push(';');
		this.addLine(elements.join(''));
	}

	protected addGetAccessorDeclaration(declaration: tt.GetAccessorDeclaration): void {
		logger.debug(`>>> Entering addGetAccessorDeclaration(declaration=${declaration})`);
		this.addAccessorDeclaration(declaration, 'get');
		logger.debug(`<<< Exiting addGetAccessorDeclaration(declaration=${declaration})`);
	}

	protected addSetAccessorDeclaration(declaration: tt.SetAccessorDeclaration): void {
		logger.debug(`>>> Entering addSetAccessorDeclaration(declaration=${declaration})`);
		this.addAccessorDeclaration(declaration, 'set');
		logger.debug(`<<< Exiting addSetAccessorDeclaration(declaration=${declaration})`);
	}

	private addAccessorDeclaration(declaration: tt.GetAccessorDeclaration | tt.SetAccessorDeclaration, prefix: 'get' | 'set'): void {
		this.addDocumentation(declaration);
		const elements: string[] = [];
		if (declaration.modifiers !== undefined) {
			logger.debug(`>>> Entering addAccessorDeclaration(declaration=${declaration},prefix=${prefix})`);
			elements.push(declaration.modifiers.map(m => m.getText()).join(' '));
			logger.debug(`<<< Exiting addAccessorDeclaration(declaration=${declaration},prefix=${prefix})`);
			elements.push(' ');
		}
		elements.push(`${prefix} `);
		elements.push(declaration.name.getText());
		if (declaration.type !== undefined) {
			elements.push(': ');
			elements.push(declaration.type.getText());
		}
		elements.push(';');
		this.addLine(elements.join(''));
	}

	protected addFunctionDeclaration(declaration: tt.FunctionDeclaration, name?: string, ensureModifier?: string): void {
		logger.debug(`>>> Entering addFunctionDeclaration(declaration=${declaration},name=${name},ensureModifier=${ensureModifier})`);
		name ??= declaration.name?.getText() ?? '';
		this.addDocumentation(declaration);
		const elements: string[] = [];
		elements.push(this.getModifiers(declaration.modifiers, ensureModifier));
		elements.push(' function ');
		elements.push(name);
		elements.push(this.getTypeParameters(declaration.typeParameters));
		elements.push('(');
		elements.push(this.getParameters(declaration.parameters));
		elements.push(')');
		elements.push(this.getReturnTypes(declaration));
		elements.push(';');
		this.addLine(elements.join(''));
		logger.debug(`<<< Exiting addFunctionDeclaration(declaration=${declaration},name=${name},ensureModifier=${ensureModifier})`);
	}

	protected addDocumentation(declaration: tt.Declaration): void {
		if (!this.context.includeDocumentation) {
			logger.debug(`>>> Entering addDocumentation(declaration=${declaration})`);
			logger.debug(`<<< Exiting addDocumentation(declaration=${declaration})`);
			return;
		}
		const documentation = Nodes.getDocumentation(declaration);
		logger.debug(`addDocumentation(declaration=${declaration}): documentation → ${documentation}`);
		if (documentation !== undefined) {
			this.addLines(documentation);
		}
	}

	protected getModifiers(modifiers: tt.NodeArray<tt.ModifierLike> | undefined, prefix?: string): string {
		if (modifiers === undefined) {
			logger.debug(`>>> Entering getModifiers(modifiers=${modifiers},prefix=${prefix})`);
			logger.debug(`<<< Exiting getModifiers(modifiers=${modifiers},prefix=${prefix})`);
			return '';
		}
		const result: string[] = [];
		if (prefix !== undefined) {
			result.push(prefix);
		}
		for (const modifier of modifiers) {
			if (modifier.kind === ts.SyntaxKind.AsyncKeyword || modifier.kind === ts.SyntaxKind.DeclareKeyword || modifier.kind === ts.SyntaxKind.ExportKeyword) {
				continue;
			}
			result.push(modifier.getText());
		}
		return result.join(' ');
	}

	protected getTypeParameters(typeParameters: tt.NodeArray<tt.TypeParameterDeclaration> | undefined): string {
		if (typeParameters === undefined) {
			logger.debug(`>>> Entering getTypeParameters(typeParameters=${typeParameters})`);
			logger.debug(`<<< Exiting getTypeParameters(typeParameters=${typeParameters})`);
			logger.debug('<<< Exiting getTypeParameters()');
			return '';
		}
		const result: string[] = [];
		result.push('<');
		result.push(typeParameters.map(p => p.getText()).join(', '));
		result.push('>');
		return result.join('');
	}

	private getParameters(parameters: tt.NodeArray<tt.ParameterDeclaration> | undefined): string {
		if (parameters === undefined) {
			logger.debug(`>>> Entering getParameters(parameters=${parameters})`);
		logger.debug(`<<< Exiting getParameters(parameters=${parameters})`);
			return '';
		}
		return parameters.map(p => p.getText()).join(', ');
	}

	private getReturnTypes(declaration: tt.MethodDeclaration | tt.FunctionDeclaration): string {
		if (declaration.type === undefined) {
			logger.debug(`>>> Entering getReturnTypes(declaration=${declaration})`);
		logger.debug(`<<< Exiting getReturnTypes(declaration=${declaration})`);
			return '';
		}
		return `: ${declaration.type.getText()}`;
	}
}

abstract class TypeEmitter extends AbstractEmitter {

	protected readonly type: tt.Symbol;
	protected readonly name: string;

	private readonly seen: Set<tt.__String>;

	constructor(context: RequestContext, source: tt.SourceFile, type: tt.Symbol, name: string) {
		super(context, source);
		logger.debug(`>>> Entering constructor(context=${context},source=${source},type=${type},name=${name})`);
		this.type = type;
		this.name = name;
		logger.debug(`constructor(context=${context},source=${source},type=${type},name=${name}): this.type → ${this.type}`);
		this.seen = new Set();
	}

	protected processMembers(members: tt.SymbolTable): void {
		for (const [_name, member] of members) {
			logger.debug(`>>> Entering processMembers(members=${members})`);
			if (!this.seen.has(_name)) {
				this.seen.add(_name);
				this.processMember(member);
				logger.debug(`<<< Exiting processMembers(members=${members})`);
			}
		}
	}

	protected processMember(member: tt.Symbol): void {
		const declarations = member.declarations;
		if (declarations === undefined) {
			logger.debug(`>>> Entering processMember(member=${member})`);
			return;
		}
		if (Symbols.isProperty(member)) {
			const declaration = declarations[0];
			if (ts.isPropertyDeclaration(declaration) || ts.isPropertySignature(declaration)) {
				this.addPropertyDeclaration(declaration);
			}
		} else if (Symbols.isMethod(member)) {
			for (const declaration of declarations) {
				if (ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration)) {
					this.addMethodDeclaration(declaration);
				}
			}
		} else if (Symbols.isSetAccessor(member) || Symbols.isGetAccessor(member)) {
			for (const declaration of declarations) {
				if (ts.isGetAccessorDeclaration(declaration)) {
					this.addGetAccessorDeclaration(declaration);
				} else if (ts.isSetAccessorDeclaration(declaration)) {
					this.addSetAccessorDeclaration(declaration);
				}
			}
		} else if (Symbols.isSignature(member)) {
			for (const declaration of declarations) {
				if (ts.isCallSignatureDeclaration(declaration)) {
					this.addCallSignatureDeclaration(declaration);
				}
			}
		} else if (Symbols.isConstructor(member)) {
			for (const declaration of declarations) {
				if (ts.isConstructorDeclaration(declaration)) {
					this.addConstructorDeclaration(declaration);
				}
			}
		}
	}

	protected override getTypeParameters(): string {
		const declarations = this.type.declarations;
		if (declarations === undefined || declarations.length === 0) {
			return '';
		}
		const declaration = declarations[0];
		if (ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) {
			if (declaration.typeParameters !== undefined) {
				return super.getTypeParameters(declaration.typeParameters);
			}
		}
		return '';
	}
}

class ClassEmitter extends TypeEmitter {

	private readonly superClasses: tt.Symbol[] | undefined;
	private readonly includePrivates: boolean;

	public readonly key: string | undefined;

	constructor(context: RequestContext, symbols: Symbols, source: tt.SourceFile, clazz: tt.Symbol, name: string, includeSuperClasses: boolean, includePrivates: boolean) {
		super(context, source, clazz, name);
		logger.debug(`>>> Entering constructor(context=${context},symbols=${symbols},source=${source},clazz=${clazz},name=${name},includeSuperClasses=${includeSuperClasses},includePrivates=${includePrivates})`);
		this.includePrivates = includePrivates;
		this.key = undefined;
		logger.debug(`constructor(context=${context},symbols=${symbols},source=${source},clazz=${clazz},name=${name},includeSuperClasses=${includeSuperClasses},includePrivates=${includePrivates}): this.includePrivates → ${this.includePrivates}`);
		if (includeSuperClasses) {
			this.superClasses = new Array<tt.Symbol>(...symbols.getAllSuperClasses(clazz));
			this.key = this.makeKey([clazz, ...this.superClasses]);
		} else {
			this.key = this.makeKey(clazz);
			this.superClasses = undefined;
			logger.debug(`constructor(context=${context},symbols=${symbols},source=${source},clazz=${clazz},name=${name},includeSuperClasses=${includeSuperClasses},includePrivates=${includePrivates}): this.superClasses → ${this.superClasses}`);
		}
	}

	public emit(): void {
		this.addLine(`declare class ${this.name}${this.getTypeParameters()} {`);
		this.increaseIndent();
		if (this.type.members !== undefined) {
			logger.debug('>>> Entering emit()');
			Symbols.fillSources(this.additionalSources, this.type);
			this.processMembers(this.type.members);
		}
		if (this.superClasses !== undefined) {
			for (let i = this.superClasses.length - 1; i >= 0; i--) {
				const superClass = this.superClasses[i];
				if (superClass.members !== undefined) {
					Symbols.fillSources(this.additionalSources, superClass);
					this.processMembers(superClass.members);
				}
			}
		}
		this.decreaseIndent();
		this.addLine('}');
		logger.debug('<<< Exiting emit()');
	}

	protected override processMember(member: tt.Symbol): void {
		if (!this.includePrivates && Symbols.isPrivate(member)) {
			return;
		}
		super.processMember(member);
	}
}

class InterfaceEmitter extends TypeEmitter {

	private readonly superTypes: tt.Symbol[];

	public readonly key: string | undefined;

	constructor(context: RequestContext, symbols: Symbols, source: tt.SourceFile, type: tt.Symbol, name: string) {
		super(context, source, type, name);
		logger.debug(`>>> Entering constructor(context=${context},symbols=${symbols},source=${source},type=${type},name=${name})`);
		this.superTypes = new Array<tt.Symbol>(...symbols.getAllSuperTypes(type)).filter(t => Symbols.isInterface(t));
		if (this.superTypes.length === 0) {
			this.key = this.makeKey(type);
		} else {
			this.key = this.makeKey([type, ...this.superTypes]);
			logger.debug(`<<< Exiting constructor(context=${context},symbols=${symbols},source=${source},type=${type},name=${name})`);
		}
	}

	public emit(): void {
		this.addLine(`interface ${this.name}${this.getTypeParameters()} {`);
		this.increaseIndent();
		if (this.type.members !== undefined) {
			Symbols.fillSources(this.additionalSources, this.type);
			this.processMembers(this.type.members);
		}
		for (let i = this.superTypes.length - 1; i >= 0; i--) {
			const superType = this.superTypes[i];
			if (superType.members !== undefined) {
				Symbols.fillSources(this.additionalSources, superType);
				this.processMembers(superType.members);
			}
		}
		this.decreaseIndent();
		this.addLine('}');
	}
}

class EnumEmitter extends AbstractEmitter {

	private readonly type: tt.Symbol;
	private readonly name: string;

	public readonly key: string | undefined;

	constructor(context: RequestContext, source: tt.SourceFile, type: tt.Symbol, name: string) {
		super(context, source);
		this.type = type;
		this.name = name;
		this.key = this.makeKey(type);
	}

	public emit(): void {
		this.addLine(`${Symbols.isConstEnum(this.type) ? 'const ' : ''}enum ${this.name} {`);
		this.increaseIndent();
		if (this.type.exports !== undefined) {
			let index = 0;
			const last = this.type.exports.size - 1;
			for (const [_name, member] of this.type.exports) {
				const declarations = member.declarations;
				if (declarations === undefined) {
					continue;
				}
				const declaration = declarations[0];
				if (ts.isEnumMember(declaration)) {
					const lines = Nodes.getLines(declaration, this.context.includeDocumentation);
					logger.debug(`emit(): lines → ${lines}`);
					if (index < last) {
						lines[lines.length - 1] += ',';
					}
					this.addLines(lines);
				}
				index++;
			}
		}
		this.decreaseIndent();
		this.addLine('}');
	}
}

class TypeLiteralEmitter extends TypeEmitter {

	public readonly key: string | undefined;

	constructor(context: RequestContext, source: tt.SourceFile, type: tt.Symbol, name: string) {
		super(context, source, type, name);
	}

	public emit(): void {
		this.addLine(`type ${this.name} = {`);
		this.increaseIndent();
		if (this.type.members !== undefined) {
			this.processMembers(this.type.members);
		}
		this.decreaseIndent();
		this.addLine('}');
		logger.debug(`>>> Entering emit(currentSourceFile=${currentSourceFile})`);
		logger.debug(`<<< Exiting emit(currentSourceFile=${currentSourceFile})`);
	}
}

class FunctionEmitter extends AbstractEmitter {

	private readonly func: tt.Symbol;
	private readonly name: string;

	constructor(context: RequestContext, source: tt.SourceFile, func: tt.Symbol, name?: string) {
		super(context, source);
		logger.debug(`>>> Entering constructor(context=${context},source=${source},func=${func},name=${name})`);
		this.func = func;
		this.name = name ?? func.getName();
		logger.debug(`<<< Exiting constructor(context=${context},source=${source},func=${func},name=${name})`);
	}

	public get key(): string | undefined {
		return undefined;
	}

	public emit(currentSourceFile: tt.SourceFile): void {
		const declarations = this.func.declarations;
		if (declarations !== undefined) {
			logger.debug(`>>> Entering emit(currentSourceFile=${currentSourceFile})`);
			for (const declaration of declarations) {
				const fileName = declaration.getSourceFile().fileName;
				logger.debug(`emit(currentSourceFile=${currentSourceFile}): fileName → ${fileName}`);
				if (fileName === currentSourceFile.fileName) {
					continue;
				}
				if (ts.isFunctionDeclaration(declaration)) {
					this.addFunctionDeclaration(declaration, this.name, 'declare');
					this.additionalSources.add(fileName);
					logger.debug(`<<< Exiting emit(currentSourceFile=${currentSourceFile})`);
				}
			}
		}
	}
}


class ModuleEmitter extends AbstractEmitter {

	private readonly module: tt.Symbol;
	private readonly name: string;

	constructor(context: RequestContext, source: tt.SourceFile, module: tt.Symbol, name?: string) {
		super(context, source);
		logger.debug(`>>> Entering constructor(context=${context},source=${source},module=${module},name=${name})`);
		this.module = module;
		this.name = name ?? module.getName();
		logger.debug(`<<< Exiting constructor(context=${context},source=${source},module=${module},name=${name})`);
	}

	public get key(): string | undefined {
		return undefined;
	}

	public emit(currentSourceFile: tt.SourceFile): void {
		this.addLine(`declare namespace ${this.name} {`);
		this.increaseIndent();
		const exports = this.module.exports;
		if (exports !== undefined) {
			this.addExports(exports, currentSourceFile);
		}
		this.decreaseIndent();
		this.addLine('}');
	}

	private addExports(members: tt.SymbolTable, currentSourceFile: tt.SourceFile): void {
		for (const [_name, member] of members) {
			logger.debug(`>>> Entering addExports(members=${members},currentSourceFile=${currentSourceFile})`);
			const declarations = member.declarations;
			if (declarations === undefined) {
				continue;
			}
			// For now we only emit function declarations. We could also emit variable declarations.
			if (Symbols.isFunction(member)) {
				for (const declaration of declarations) {
					const fileName = declaration.getSourceFile().fileName;
					logger.debug(`addExports(members=${members},currentSourceFile=${currentSourceFile}): fileName → ${fileName}`);
					if (fileName === currentSourceFile.fileName) {
						continue;
					}
					if (ts.isFunctionDeclaration(declaration)) {
						this.addFunctionDeclaration(declaration, undefined, 'declare');
						this.additionalSources.add(fileName);
						logger.debug(`<<< Exiting addExports(members=${members},currentSourceFile=${currentSourceFile})`);
					}
				}
			}
		}
	}
}

export class CodeSnippetBuilder extends ProgramContext implements SnippetProvider {

	private readonly lines: string[];
	private source: string | undefined;
	private readonly additionalSources: Set<string>;
	private indent: number = 0;

	private readonly context: RequestContext;
	private readonly symbols: Symbols;
	private readonly currentSourceFile: tt.SourceFile;

	constructor(context: RequestContext, symbols: Symbols, currentSourceFile: tt.SourceFile) {
		super();
		logger.debug(`>>> Entering constructor(context=${context},symbols=${symbols},currentSourceFile=${currentSourceFile})`);
		this.lines = [];
		this.source = undefined;
		logger.debug(`constructor(context=${context},symbols=${symbols},currentSourceFile=${currentSourceFile}): this.lines → ${this.lines}`);
		this.additionalSources = new Set();
		this.context = context;
		this.symbols = symbols;
		this.currentSourceFile = currentSourceFile;
		logger.debug(`constructor(context=${context},symbols=${symbols},currentSourceFile=${currentSourceFile}): this.currentSourceFile → ${this.currentSourceFile}`);
	}

	protected override getSymbolInfo(symbol: tt.Symbol): { skip: true } | { skip: false; primary: tt.SourceFile } {
		const result = super.getSymbolInfo(symbol);
		logger.debug(`getSymbolInfo(symbol=${symbol}): result → ${result}`);
		if (result.skip === false && result.primary.fileName === this.currentSourceFile.fileName) {
			logger.debug(`>>> Entering getSymbolInfo(symbol=${symbol})`);
		logger.debug(`<<< Exiting getSymbolInfo(symbol=${symbol})`);
			return { skip: true };
		}
		return result;
	}


	protected increaseIndent(): void {
		this.indent++;
	}

	protected decreaseIndent(): void {
		this.indent--;
	}

	protected getProgram(): tt.Program {
		logger.debug('>>> Entering getProgram()');
		logger.debug('<<< Exiting getProgram()');
		return this.symbols.getProgram();
	}

	private addSource(source: string): void {
		if (this.source === undefined) {
			logger.debug(`>>> Entering addSource(source=${source})`);
			logger.debug(`<<< Exiting addSource(source=${source})`);
			this.source = source;
		} else {
			logger.debug(`addSource(source=${source}): this.source → ${this.source}`);
			this.additionalSources.add(source);
		}
	}

	private addAdditionalSource(sources: Set<string> | undefined): void {
		if (sources === undefined) {
			logger.debug(`>>> Entering addAdditionalSource(sources=${sources})`);
			logger.debug(`<<< Exiting addAdditionalSource(sources=${sources})`);
			return;
		}
		for (const source of sources) {
			this.additionalSources.add(source);
		}
	}

	public isEmpty(): boolean {
		logger.debug('>>> Entering isEmpty()');
		logger.debug('<<< Exiting isEmpty()');
		return this.lines.length === 0 || this.source === undefined;
	}

	public snippet(key: string | undefined): CodeSnippet {
		if (this.source === undefined) {
			logger.debug(`>>> Entering snippet(key=${key})`);
			logger.debug(`<<< Exiting snippet(key=${key})`);
			throw new RecoverableError('No source', RecoverableError.NoSourceFile);
		}
		this.additionalSources.delete(this.source);
		return CodeSnippet.create(key, this.source, this.additionalSources.size === 0 ? undefined : [...this.additionalSources], this.lines.join('\n'));
	}

	public addDeclaration(declaration: tt.Declaration): void {
		const sourceFile = declaration.getSourceFile();
		logger.debug(`addDeclaration(declaration=${declaration}): sourceFile → ${sourceFile}`);
		if (sourceFile.fileName === this.currentSourceFile.fileName || this.skipDeclaration(declaration, sourceFile)) {
			logger.debug(`>>> Entering addDeclaration(declaration=${declaration})`);
			logger.debug(`<<< Exiting addDeclaration(declaration=${declaration})`);
			return;
		}
		this.addLines(Nodes.getLines(declaration, this.context.includeDocumentation, sourceFile));
		this.addSource(sourceFile.fileName);
	}

	public addLines(lines: string[]): void {
		if (lines.length === 0) {
			return;
		}
		if (this.indent === 0) {
			this.lines.push(...lines);
		} else {
			this.lines.push(...lines.map(line => `${'\t'.repeat(this.indent)}${line}`));
		}
	}

	public addClassSymbol(clazz: tt.Symbol, name: string, includeSuperClasses: boolean = true, includePrivates: boolean = false): void {
		if (!Symbols.isClass(clazz)) {
			logger.debug(`>>> Entering addClassSymbol(clazz=${clazz},name=${name},includeSuperClasses=${includeSuperClasses},includePrivates=${includePrivates})`);
			return;
		}
		const info = this.getSymbolInfo(clazz);
		if (info.skip) {
			return;
		}
		this.addEmitter(new ClassEmitter(this.context, this.symbols, info.primary, clazz, name, includeSuperClasses, includePrivates));
		logger.debug(`addClassSymbol(clazz=${clazz},name=${name},includeSuperClasses=${includeSuperClasses},includePrivates=${includePrivates}): info → ${info}`);
	}

	public addTypeLiteralSymbol(type: tt.Symbol, name: string): void {
		if (!Symbols.isTypeLiteral(type)) {
			logger.debug(`>>> Entering addTypeLiteralSymbol(type=${type},name=${name})`);
			return;
		}
		const info = this.getSymbolInfo(type);
		if (info.skip) {
			return;
		}
		this.addEmitter(new TypeLiteralEmitter(this.context, info.primary, type, name));
		logger.debug(`addTypeLiteralSymbol(type=${type},name=${name}): info → ${info}`);
	}

	public addInterfaceSymbol(iface: tt.Symbol, name: string): void {
		if (!Symbols.isInterface(iface)) {
			logger.debug(`>>> Entering addInterfaceSymbol(iface=${iface},name=${name})`);
			return;
		}
		const info = this.getSymbolInfo(iface);
		if (info.skip) {
			return;
		}
		this.addEmitter(new InterfaceEmitter(this.context, this.symbols, info.primary, iface, name));
		logger.debug(`addInterfaceSymbol(iface=${iface},name=${name}): info → ${info}`);
	}

	public addTypeAliasSymbol(symbol: tt.Symbol, _name: string): void {
		if (!Symbols.isTypeAlias(symbol)) {
			logger.debug(`>>> Entering addTypeAliasSymbol(symbol=${symbol},_name=${_name})`);
			logger.debug(`<<< Exiting addTypeAliasSymbol(symbol=${symbol},_name=${_name})`);
			return;
		}
		// This should not happens since we flatten the type aliases in the symbols.
	}

	public addEnumSymbol(enm: tt.Symbol, name: string): void {
		if (!Symbols.isEnum(enm)) {
			logger.debug(`>>> Entering addEnumSymbol(enm=${enm},name=${name})`);
			return;
		}
		const info = this.getSymbolInfo(enm);
		if (info.skip) {
			return;
		}
		this.addEmitter(new EnumEmitter(this.context, info.primary, enm, name));
		logger.debug(`addEnumSymbol(enm=${enm},name=${name}): info → ${info}`);
	}

	public addFunctionSymbol(func: tt.Symbol, name?: string): void {
		if (!Symbols.isFunction(func)) {
			logger.debug(`>>> Entering addFunctionSymbol(func=${func},name=${name})`);
			return;
		}
		const info = this.getSymbolInfo(func);
		if (info.skip) {
			return;
		}
		this.addEmitter(new FunctionEmitter(this.context, info.primary, func, name));
		logger.debug(`addFunctionSymbol(func=${func},name=${name}): info → ${info}`);
	}

	public addModuleSymbol(module: tt.Symbol, name?: string): void {
		if (!Symbols.isValueModule(module)) {
			logger.debug(`>>> Entering addModuleSymbol(module=${module},name=${name})`);
			return;
		}
		const info = this.getSymbolInfo(module);
		if (info.skip) {
			return;
		}
		this.addEmitter(new ModuleEmitter(this.context, info.primary, module, name));
		logger.debug(`addModuleSymbol(module=${module},name=${name}): info → ${info}`);
	}

	public addTypeSymbol(type: tt.Symbol, name?: string): void {
		if (name === undefined && Symbols.isInternal(type)) {
			logger.debug(`>>> Entering addTypeSymbol(type=${type},name=${name})`);
			logger.debug(`<<< Exiting addTypeSymbol(type=${type},name=${name})`);
			return;
		}
		const symbolName = name ?? type.getName();
		logger.debug(`addTypeSymbol(type=${type},name=${name}): symbolName → ${symbolName}`);
		if (Symbols.isClass(type)) {
			this.addClassSymbol(type, symbolName);
		} else if (Symbols.isInterface(type)) {
			this.addInterfaceSymbol(type, symbolName);
		} else if (Symbols.isTypeAlias(type)) {
			this.addTypeAliasSymbol(type, symbolName);
		} else if (Symbols.isEnum(type)) {
			this.addEnumSymbol(type, symbolName);
		} else if (Symbols.isFunction(type)) {
			this.addFunctionSymbol(type, symbolName);
		} else if (Symbols.isValueModule(type)) {
			this.addModuleSymbol(type, symbolName);
		} else if (Symbols.isTypeLiteral(type) && symbolName !== undefined) {
			this.addTypeLiteralSymbol(type, symbolName);
		}
	}

	private addEmitter(emitter: AbstractEmitter): void {
		let lines: string[] | undefined;
		let uri: string | undefined;
		let additionalUris: Set<string> | undefined;
		const session = this.context.session;
		if (emitter.key !== undefined) {
			logger.debug(`>>> Entering addEmitter(emitter=${emitter})`);
			const code = session.getCachedCode(emitter.key);
			if (code !== undefined) {
				logger.debug(`addEmitter(emitter=${emitter}): code → ${code}`);
				lines = code.value;
				uri = code.uri;
				additionalUris = code.additionalUris;
			logger.debug(`<<< Exiting addEmitter(emitter=${emitter})`);
			}
		}
		if (lines === undefined || uri === undefined) {
			emitter.emit(this.currentSourceFile);
			lines = emitter.getLines();
			uri = emitter.source;
			additionalUris = emitter.getAdditionalSources();
			if (emitter.key !== undefined) {
				session.cacheCode(emitter.key, { value: lines, uri, additionalUris });
			}
		}
		if (this.indent === 0) {
			this.lines.push(...lines);
		} else {
			this.lines.push(...lines.map(line => `${'\t'.repeat(this.indent)}${line}`));
		}
		this.addSource(uri);
		this.addAdditionalSource(additionalUris);
	}
}