/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../base/browser/dom.js';
import * as domStylesheets from '../../../base/browser/domStylesheets.js';
import * as cssJs from '../../../base/browser/cssValue.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { IDisposable, DisposableStore, Disposable, toDisposable, DisposableMap } from '../../../base/common/lifecycle.js';
import { LinkedList } from '../../../base/common/linkedList.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { URI } from '../../../base/common/uri.js';
import { ICodeEditor, IDiffEditor } from '../editorBrowser.js';
import { ICodeEditorOpenHandler, ICodeEditorService } from './codeEditorService.js';
import { IContentDecorationRenderOptions, IDecorationRenderOptions, IThemeDecorationRenderOptions, isThemeColor } from '../../common/editorCommon.js';
import { IModelDecorationOptions, IModelDecorationOverviewRulerOptions, InjectedTextOptions, ITextModel, OverviewRulerLane, TrackedRangeStickiness } from '../../common/model.js';
import { IResourceEditorInput } from '../../../platform/editor/common/editor.js';
import { IColorTheme, IThemeService } from '../../../platform/theme/common/themeService.js';
import { ThemeColor } from '../../../base/common/themables.js';

export abstract class AbstractCodeEditorService extends Disposable implements ICodeEditorService {

	declare readonly _serviceBrand: undefined;

	private readonly _onWillCreateCodeEditor = this._register(new Emitter<void>());
	public readonly onWillCreateCodeEditor = this._onWillCreateCodeEditor.event;

	private readonly _onCodeEditorAdd: Emitter<ICodeEditor> = this._register(new Emitter<ICodeEditor>());
	public readonly onCodeEditorAdd: Event<ICodeEditor> = this._onCodeEditorAdd.event;

	private readonly _onCodeEditorRemove: Emitter<ICodeEditor> = this._register(new Emitter<ICodeEditor>());
	public readonly onCodeEditorRemove: Event<ICodeEditor> = this._onCodeEditorRemove.event;

	private readonly _onWillCreateDiffEditor = this._register(new Emitter<void>());
	public readonly onWillCreateDiffEditor = this._onWillCreateDiffEditor.event;

	private readonly _onDiffEditorAdd: Emitter<IDiffEditor> = this._register(new Emitter<IDiffEditor>());
	public readonly onDiffEditorAdd: Event<IDiffEditor> = this._onDiffEditorAdd.event;

	private readonly _onDiffEditorRemove: Emitter<IDiffEditor> = this._register(new Emitter<IDiffEditor>());
	public readonly onDiffEditorRemove: Event<IDiffEditor> = this._onDiffEditorRemove.event;

	private readonly _onDidChangeTransientModelProperty: Emitter<ITextModel> = this._register(new Emitter<ITextModel>());
	public readonly onDidChangeTransientModelProperty: Event<ITextModel> = this._onDidChangeTransientModelProperty.event;

	protected readonly _onDecorationTypeRegistered: Emitter<string> = this._register(new Emitter<string>());
	public onDecorationTypeRegistered: Event<string> = this._onDecorationTypeRegistered.event;

	private readonly _codeEditors: { [editorId: string]: ICodeEditor };
	private readonly _diffEditors: { [editorId: string]: IDiffEditor };
	protected _globalStyleSheet: GlobalStyleSheet | null;
	private readonly _decorationOptionProviders = new Map<string, IModelDecorationOptionsProvider>();
	private readonly _editorStyleSheets = new Map<string, RefCountedStyleSheet>();
	private readonly _codeEditorOpenHandlers = new LinkedList<ICodeEditorOpenHandler>();

	constructor(
		@IThemeService private readonly _themeService: IThemeService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_themeService=${_themeService})`);
		this._codeEditors = Object.create(null);
		this._diffEditors = Object.create(null);
		this._globalStyleSheet = null;
		consoleObservableLogger.debug(`constructor(styleSheet=${styleSheet}): this._styleSheet → ${this._styleSheet}`);
	}

	willCreateCodeEditor(): void {
		consoleObservableLogger.debug('>>> Entering willCreateCodeEditor()');
		this._onWillCreateCodeEditor.fire();
		consoleObservableLogger.debug('<<< Exiting willCreateCodeEditor()');
	}

	addCodeEditor(editor: ICodeEditor): void {
		consoleObservableLogger.debug(`>>> Entering addCodeEditor(editor=${editor})`);
		this._codeEditors[editor.getId()] = editor;
		this._onCodeEditorAdd.fire(editor);
		consoleObservableLogger.debug(`<<< Exiting addCodeEditor(editor=${editor})`);
	}

	removeCodeEditor(editor: ICodeEditor): void {
		if (delete this._codeEditors[editor.getId()]) {
			consoleObservableLogger.debug(`>>> Entering removeCodeEditor(editor=${editor})`);
			this._onCodeEditorRemove.fire(editor);
			consoleObservableLogger.debug(`<<< Exiting removeCodeEditor(editor=${editor})`);
		}
	}

	listCodeEditors(): ICodeEditor[] {
		consoleObservableLogger.debug('>>> Entering listCodeEditors()');
		consoleObservableLogger.debug('<<< Exiting listCodeEditors()');
		return Object.keys(this._codeEditors).map(id => this._codeEditors[id]);
	}

	willCreateDiffEditor(): void {
		consoleObservableLogger.debug('>>> Entering willCreateDiffEditor()');
		this._onWillCreateDiffEditor.fire();
		consoleObservableLogger.debug('<<< Exiting willCreateDiffEditor()');
	}

	addDiffEditor(editor: IDiffEditor): void {
		consoleObservableLogger.debug(`>>> Entering addDiffEditor(editor=${editor})`);
		this._diffEditors[editor.getId()] = editor;
		this._onDiffEditorAdd.fire(editor);
		consoleObservableLogger.debug(`<<< Exiting addDiffEditor(editor=${editor})`);
	}

	removeDiffEditor(editor: IDiffEditor): void {
		if (delete this._diffEditors[editor.getId()]) {
			consoleObservableLogger.debug(`>>> Entering removeDiffEditor(editor=${editor})`);
			this._onDiffEditorRemove.fire(editor);
			consoleObservableLogger.debug(`<<< Exiting removeDiffEditor(editor=${editor})`);
		}
	}

	listDiffEditors(): IDiffEditor[] {
		consoleObservableLogger.debug('>>> Entering listDiffEditors()');
		consoleObservableLogger.debug('<<< Exiting listDiffEditors()');
		return Object.keys(this._diffEditors).map(id => this._diffEditors[id]);
	}

	getFocusedCodeEditor(): ICodeEditor | null {
		let editorWithWidgetFocus: ICodeEditor | null = null;

		const editors = this.listCodeEditors();
		for (const editor of editors) {
		consoleObservableLogger.debug('>>> Entering getFocusedCodeEditor()');

			if (editor.hasTextFocus()) {
				// bingo!
				return editor;
			}

			if (editor.hasWidgetFocus()) {
				editorWithWidgetFocus = editor;
			}
		}

		consoleObservableLogger.debug(`getFocusedCodeEditor(): editorWithWidgetFocus → ${editorWithWidgetFocus}`);
		return editorWithWidgetFocus;
	}


	private _getOrCreateGlobalStyleSheet(): GlobalStyleSheet {
		if (!this._globalStyleSheet) {
			consoleObservableLogger.debug('>>> Entering _getOrCreateGlobalStyleSheet()');
			consoleObservableLogger.debug('<<< Exiting _getOrCreateGlobalStyleSheet()');
			this._globalStyleSheet = this._createGlobalStyleSheet();
		}
		return this._globalStyleSheet;
	}

	protected _createGlobalStyleSheet(): GlobalStyleSheet {
		consoleObservableLogger.debug('>>> Entering _createGlobalStyleSheet()');
		consoleObservableLogger.debug('<<< Exiting _createGlobalStyleSheet()');
		return new GlobalStyleSheet(domStylesheets.createStyleSheet());
	}

	private _getOrCreateStyleSheet(editor: ICodeEditor | undefined): GlobalStyleSheet | RefCountedStyleSheet {
		if (!editor) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateStyleSheet(editor=${editor})`);
			return this._getOrCreateGlobalStyleSheet();
		}
		const domNode = editor.getContainerDomNode();
		consoleObservableLogger.debug(`_getOrCreateStyleSheet(editor=${editor}): domNode → ${domNode}`);
		if (!dom.isInShadowDOM(domNode)) {
			return this._getOrCreateGlobalStyleSheet();
		}
		const editorId = editor.getId();
		consoleObservableLogger.debug(`_getOrCreateStyleSheet(editor=${editor}): editorId → ${editorId}`);
		if (!this._editorStyleSheets.has(editorId)) {
			const refCountedStyleSheet = new RefCountedStyleSheet(this, editorId, domStylesheets.createStyleSheet(domNode));
			this._editorStyleSheets.set(editorId, refCountedStyleSheet);
			consoleObservableLogger.debug(`_getOrCreateStyleSheet(editor=${editor}): refCountedStyleSheet → ${refCountedStyleSheet}`);
		}
		return this._editorStyleSheets.get(editorId)!;
	}

	_removeEditorStyleSheets(editorId: string): void {
		consoleObservableLogger.debug(`>>> Entering _removeEditorStyleSheets(editorId=${editorId})`);
		this._editorStyleSheets.delete(editorId);
		consoleObservableLogger.debug(`<<< Exiting _removeEditorStyleSheets(editorId=${editorId})`);
	}

	public registerDecorationType(description: string, key: string, options: IDecorationRenderOptions, parentTypeKey?: string, editor?: ICodeEditor): IDisposable {
		let provider = this._decorationOptionProviders.get(key);
		consoleObservableLogger.debug(`registerDecorationType(description=${description},key=${key},options=${options},parentTypeKey=${parentTypeKey},editor=${editor}): provider → ${provider}`);
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering registerDecorationType(description=${description},key=${key},options=${options},parentTypeKey=${parentTypeKey},editor=${editor})`);
			const styleSheet = this._getOrCreateStyleSheet(editor);
			const providerArgs: ProviderArguments = {
				styleSheet: styleSheet,
				key: key,
				parentTypeKey: parentTypeKey,
				options: options || Object.create(null)
			};
			if (!parentTypeKey) {
				consoleObservableLogger.debug(`registerDecorationType(description=${description},key=${key},options=${options},parentTypeKey=${parentTypeKey},editor=${editor}): styleSheet → ${styleSheet}`);
				provider = new DecorationTypeOptionsProvider(description, this._themeService, styleSheet, providerArgs);
			} else {
				provider = new DecorationSubTypeOptionsProvider(this._themeService, styleSheet, providerArgs);
			}
			this._decorationOptionProviders.set(key, provider);
			consoleObservableLogger.debug(`<<< Exiting registerDecorationType(description=${description},key=${key},options=${options},parentTypeKey=${parentTypeKey},editor=${editor})`);
			this._onDecorationTypeRegistered.fire(key);
		}
		provider.refCount++;
		return {
			dispose: () => {
				this.removeDecorationType(key);
				consoleObservableLogger.debug('>>> Entering dispose()');
				consoleObservableLogger.debug(`dispose(): this._beforeContentRules → ${this._beforeContentRules}`);
				consoleObservableLogger.debug('<<< Exiting dispose()');
			}
		};
	}

	public listDecorationTypes(): string[] {
		consoleObservableLogger.debug('>>> Entering listDecorationTypes()');
		consoleObservableLogger.debug('<<< Exiting listDecorationTypes()');
		return Array.from(this._decorationOptionProviders.keys());
	}

	public removeDecorationType(key: string): void {
		const provider = this._decorationOptionProviders.get(key);
		consoleObservableLogger.debug(`removeDecorationType(key=${key}): provider → ${provider}`);
		if (provider) {
			consoleObservableLogger.debug(`>>> Entering removeDecorationType(key=${key})`);
			provider.refCount--;
			if (provider.refCount <= 0) {
				this._decorationOptionProviders.delete(key);
				provider.dispose();
				this.listCodeEditors().forEach((ed) => ed.removeDecorationsByType(key));
				consoleObservableLogger.debug(`<<< Exiting removeDecorationType(key=${key})`);
			}
		}
	}

	public resolveDecorationOptions(decorationTypeKey: string, writable: boolean): IModelDecorationOptions {
		const provider = this._decorationOptionProviders.get(decorationTypeKey);
		consoleObservableLogger.debug(`resolveDecorationOptions(decorationTypeKey=${decorationTypeKey},writable=${writable}): provider → ${provider}`);
		if (!provider) {
			consoleObservableLogger.debug(`>>> Entering resolveDecorationOptions(decorationTypeKey=${decorationTypeKey},writable=${writable})`);
		consoleObservableLogger.debug(`<<< Exiting resolveDecorationOptions(decorationTypeKey=${decorationTypeKey},writable=${writable})`);
			throw new Error('Unknown decoration type key: ' + decorationTypeKey);
		}
		return provider.getOptions(this, writable);
	}

	public resolveDecorationCSSRules(decorationTypeKey: string) {
		consoleObservableLogger.debug(`>>> Entering resolveDecorationCSSRules(decorationTypeKey=${decorationTypeKey})`);
		const provider = this._decorationOptionProviders.get(decorationTypeKey);
		if (!provider) {
			consoleObservableLogger.debug(`resolveDecorationCSSRules(decorationTypeKey=${decorationTypeKey}): provider → ${provider}`);
		consoleObservableLogger.debug('<<< Exiting resolveDecorationCSSRules()');
			return null;
		}
		return provider.resolveDecorationCSSRules();
	}

	private readonly _transientWatchers = this._register(new DisposableMap<string, ModelTransientSettingWatcher>());
	private readonly _modelProperties = new Map<string, Map<string, unknown>>();

	public setModelProperty(resource: URI, key: string, value: unknown): void {
		const key1 = resource.toString();
		consoleObservableLogger.debug(`setModelProperty(resource=${resource},key=${key},value=${value}): key1 → ${key1}`);
		let dest: Map<string, unknown>;
		if (this._modelProperties.has(key1)) {
			consoleObservableLogger.debug(`>>> Entering setModelProperty(resource=${resource},key=${key},value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting setModelProperty(resource=${resource},key=${key},value=${value})`);
			dest = this._modelProperties.get(key1)!;
		} else {
			dest = new Map<string, unknown>();
			this._modelProperties.set(key1, dest);
		}

		dest.set(key, value);
	}

	public getModelProperty(resource: URI, key: string): unknown {
		const key1 = resource.toString();
		consoleObservableLogger.debug(`getModelProperty(resource=${resource},key=${key}): key1 → ${key1}`);
		if (this._modelProperties.has(key1)) {
			consoleObservableLogger.debug(`>>> Entering getModelProperty(resource=${resource},key=${key})`);
			const innerMap = this._modelProperties.get(key1)!;
			consoleObservableLogger.debug(`<<< Exiting getModelProperty(resource=${resource},key=${key})`);
			consoleObservableLogger.debug(`getModelProperty(resource=${resource},key=${key}): innerMap → ${innerMap}`);
			return innerMap.get(key);
		}
		return undefined;
	}

	public setTransientModelProperty(model: ITextModel, key: string, value: unknown): void {
		const uri = model.uri.toString();
		consoleObservableLogger.debug(`setTransientModelProperty(model=${model},key=${key},value=${value}): uri → ${uri}`);

		let w = this._transientWatchers.get(uri);
		consoleObservableLogger.debug(`setTransientModelProperty(model=${model},key=${key},value=${value}): w → ${w}`);
		if (!w) {
			consoleObservableLogger.debug(`>>> Entering setTransientModelProperty(model=${model},key=${key},value=${value})`);
			w = new ModelTransientSettingWatcher(uri, model, this);
			consoleObservableLogger.debug(`<<< Exiting setTransientModelProperty(model=${model},key=${key},value=${value})`);
			this._transientWatchers.set(uri, w);
		}

		const previousValue = w.get(key);
		consoleObservableLogger.debug(`setTransientModelProperty(model=${model},key=${key},value=${value}): previousValue → ${previousValue}`);
		if (previousValue !== value) {
			w.set(key, value);
			this._onDidChangeTransientModelProperty.fire(model);
		}
	}

	public getTransientModelProperty(model: ITextModel, key: string): unknown {
		const uri = model.uri.toString();
		consoleObservableLogger.debug(`getTransientModelProperty(model=${model},key=${key}): uri → ${uri}`);

		const watcher = this._transientWatchers.get(uri);
		if (!watcher) {
			consoleObservableLogger.debug(`>>> Entering getTransientModelProperty(model=${model},key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting getTransientModelProperty(model=${model},key=${key})`);
			return undefined;
		}

		return watcher.get(key);
	}

	public getTransientModelProperties(model: ITextModel): [string, unknown][] | undefined {
		const uri = model.uri.toString();
		consoleObservableLogger.debug(`getTransientModelProperties(model=${model}): uri → ${uri}`);

		const watcher = this._transientWatchers.get(uri);
		if (!watcher) {
			consoleObservableLogger.debug(`>>> Entering getTransientModelProperties(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting getTransientModelProperties(model=${model})`);
			return undefined;
		}

		return watcher.keys().map(key => [key, watcher.get(key)]);
	}

	_removeWatcher(w: ModelTransientSettingWatcher): void {
		consoleObservableLogger.debug(`>>> Entering _removeWatcher(w=${w})`);
		this._transientWatchers.deleteAndDispose(w.uri);
		consoleObservableLogger.debug(`<<< Exiting _removeWatcher(w=${w})`);
	}

	abstract getActiveCodeEditor(): ICodeEditor | null;

	async openCodeEditor(input: IResourceEditorInput, source: ICodeEditor | null, sideBySide?: boolean): Promise<ICodeEditor | null> {
		for (const handler of this._codeEditorOpenHandlers) {
			consoleObservableLogger.debug(`>>> Entering openCodeEditor(input=${input},source=${source},sideBySide=${sideBySide})`);
			const candidate = await handler(input, source, sideBySide);
			if (candidate !== null) {
				consoleObservableLogger.debug(`openCodeEditor(input=${input},source=${source},sideBySide=${sideBySide}): candidate → ${candidate}`);
				return candidate;
			consoleObservableLogger.debug(`<<< Exiting openCodeEditor(input=${input},source=${source},sideBySide=${sideBySide})`);
			}
		}
		return null;
	}

	registerCodeEditorOpenHandler(handler: ICodeEditorOpenHandler): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerCodeEditorOpenHandler(handler=${handler})`);
		const rm = this._codeEditorOpenHandlers.unshift(handler);
		consoleObservableLogger.debug(`registerCodeEditorOpenHandler(handler=${handler}): rm → ${rm}`);
		consoleObservableLogger.debug(`<<< Exiting registerCodeEditorOpenHandler(handler=${handler})`);
		return toDisposable(rm);
	}
}

export class ModelTransientSettingWatcher extends Disposable {
	public readonly uri: string;
	private readonly _values: { [key: string]: unknown };

	constructor(uri: string, model: ITextModel, owner: AbstractCodeEditorService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(uri=${uri},model=${model},owner=${owner})`);

		this.uri = uri;
		this._values = {};
		consoleObservableLogger.debug(`constructor(uri=${uri},model=${model},owner=${owner}): this.uri → ${this.uri}`);
		this._register(model.onWillDispose(() => owner._removeWatcher(this)));
	}

	public set(key: string, value: unknown): void {
		consoleObservableLogger.debug(`>>> Entering set(key=${key},value=${value})`);
		this._values[key] = value;
		consoleObservableLogger.debug(`<<< Exiting set(key=${key},value=${value})`);
	}

	public get(key: string): unknown {
		consoleObservableLogger.debug(`>>> Entering get(key=${key})`);
		consoleObservableLogger.debug(`<<< Exiting get(key=${key})`);
		return this._values[key];
	}

	public keys(): string[] {
		consoleObservableLogger.debug('>>> Entering keys()');
		consoleObservableLogger.debug('<<< Exiting keys()');
		return Object.keys(this._values);
	}
}

class RefCountedStyleSheet {

	private readonly _parent: AbstractCodeEditorService;
	private readonly _editorId: string;
	private readonly _styleSheet: HTMLStyleElement;
	private _refCount: number;

	public get sheet() {
		consoleObservableLogger.debug('>>> Entering sheet()');
		consoleObservableLogger.debug('<<< Exiting sheet()');
		return this._styleSheet.sheet as CSSStyleSheet;
	}

	constructor(parent: AbstractCodeEditorService, editorId: string, styleSheet: HTMLStyleElement) {
		consoleObservableLogger.debug(`>>> Entering constructor(parent=${parent},editorId=${editorId},styleSheet=${styleSheet})`);
		this._parent = parent;
		this._editorId = editorId;
		this._styleSheet = styleSheet;
		consoleObservableLogger.debug(`constructor(parent=${parent},editorId=${editorId},styleSheet=${styleSheet}): this._parent → ${this._parent}`);
		consoleObservableLogger.debug(`constructor(parent=${parent},editorId=${editorId},styleSheet=${styleSheet}): this._refCount → ${this._refCount}`);
		this._refCount = 0;
	}

	public ref(): void {
		consoleObservableLogger.debug('>>> Entering ref()');
		this._refCount++;
		consoleObservableLogger.debug('<<< Exiting ref()');
	}

	public unref(): void {
		this._refCount--;
		if (this._refCount === 0) {
			consoleObservableLogger.debug('>>> Entering unref()');
			this._styleSheet.remove();
			consoleObservableLogger.debug('<<< Exiting unref()');
			this._parent._removeEditorStyleSheets(this._editorId);
		}
	}

	public insertRule(selector: string, rule: string): void {
		consoleObservableLogger.debug(`>>> Entering insertRule(selector=${selector},rule=${rule})`);
		domStylesheets.createCSSRule(selector, rule, this._styleSheet);
		consoleObservableLogger.debug(`<<< Exiting insertRule(selector=${selector},rule=${rule})`);
	}

	public removeRulesContainingSelector(ruleName: string): void {
		consoleObservableLogger.debug(`>>> Entering removeRulesContainingSelector(ruleName=${ruleName})`);
		domStylesheets.removeCSSRulesContainingSelector(ruleName, this._styleSheet);
		consoleObservableLogger.debug(`<<< Exiting removeRulesContainingSelector(ruleName=${ruleName})`);
	}
}

export class GlobalStyleSheet {
	private readonly _styleSheet: HTMLStyleElement;

	public get sheet() {
		return this._styleSheet.sheet as CSSStyleSheet;
	}

	constructor(styleSheet: HTMLStyleElement) {
		consoleObservableLogger.debug(`>>> Entering constructor(styleSheet=${styleSheet})`);
		this._styleSheet = styleSheet;
		consoleObservableLogger.debug(`<<< Exiting constructor(styleSheet=${styleSheet})`);
	}

	public ref(): void {
	}

	public unref(): void {
	}

	public insertRule(selector: string, rule: string): void {
		domStylesheets.createCSSRule(selector, rule, this._styleSheet);
	}

	public removeRulesContainingSelector(ruleName: string): void {
		domStylesheets.removeCSSRulesContainingSelector(ruleName, this._styleSheet);
	}
}

interface IModelDecorationOptionsProvider extends IDisposable {
	refCount: number;
	getOptions(codeEditorService: AbstractCodeEditorService, writable: boolean): IModelDecorationOptions;
	resolveDecorationCSSRules(): CSSRuleList;
}

class DecorationSubTypeOptionsProvider implements IModelDecorationOptionsProvider {

	private readonly _styleSheet: GlobalStyleSheet | RefCountedStyleSheet;
	public refCount: number;

	private readonly _parentTypeKey: string;
	private _beforeContentRules: DecorationCSSRules | null;
	private _afterContentRules: DecorationCSSRules | null;

	constructor(themeService: IThemeService, styleSheet: GlobalStyleSheet | RefCountedStyleSheet, providerArgs: ProviderArguments) {
		consoleObservableLogger.debug(`>>> Entering constructor(themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs})`);
		this._styleSheet = styleSheet;
		this._styleSheet.ref();
		this._parentTypeKey = providerArgs.parentTypeKey!;
		consoleObservableLogger.debug(`constructor(themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this._styleSheet → ${this._styleSheet}`);
		this.refCount = 0;

		consoleObservableLogger.debug(`constructor(themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this._parentTypeKey → ${this._parentTypeKey}`);
		this._beforeContentRules = new DecorationCSSRules(ModelDecorationCSSRuleType.BeforeContentClassName, providerArgs, themeService);
		this._afterContentRules = new DecorationCSSRules(ModelDecorationCSSRuleType.AfterContentClassName, providerArgs, themeService);
		consoleObservableLogger.debug(`<<< Exiting constructor(themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs})`);
	}

	public getOptions(codeEditorService: AbstractCodeEditorService, writable: boolean): IModelDecorationOptions {
		const options = codeEditorService.resolveDecorationOptions(this._parentTypeKey, true);
		consoleObservableLogger.debug(`getOptions(codeEditorService=${codeEditorService},writable=${writable}): options → ${options}`);
		if (this._beforeContentRules) {
			consoleObservableLogger.debug(`>>> Entering getOptions(codeEditorService=${codeEditorService},writable=${writable})`);
			options.beforeContentClassName = this._beforeContentRules.className;
		}
		if (this._afterContentRules) {
			options.afterContentClassName = this._afterContentRules.className;
		}
		return options;
	}

	public resolveDecorationCSSRules(): CSSRuleList {
		return this._styleSheet.sheet.cssRules;
	}

	public dispose(): void {
		if (this._beforeContentRules) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			this._beforeContentRules.dispose();
			this._beforeContentRules = null;
		}
		if (this._afterContentRules) {
			this._afterContentRules.dispose();
			this._afterContentRules = null;
		}
		this._styleSheet.unref();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

interface ProviderArguments {
	styleSheet: GlobalStyleSheet | RefCountedStyleSheet;
	key: string;
	parentTypeKey?: string;
	options: IDecorationRenderOptions;
}


class DecorationTypeOptionsProvider implements IModelDecorationOptionsProvider {

	private readonly _disposables = new DisposableStore();
	private readonly _styleSheet: GlobalStyleSheet | RefCountedStyleSheet;
	public refCount: number;

	public description: string;
	public className: string | undefined;
	public inlineClassName: string | undefined;
	public inlineClassNameAffectsLetterSpacing: boolean | undefined;
	public beforeContentClassName: string | undefined;
	public afterContentClassName: string | undefined;
	public glyphMarginClassName: string | undefined;
	public isWholeLine: boolean;
	public lineHeight: number | undefined;
	public fontSize: string | undefined;
	public fontFamily: string | undefined;
	public fontWeight: string | undefined;
	public fontStyle: string | undefined;
	public overviewRuler: IModelDecorationOverviewRulerOptions | undefined;
	public stickiness: TrackedRangeStickiness | undefined;
	public beforeInjectedText: InjectedTextOptions | undefined;
	public afterInjectedText: InjectedTextOptions | undefined;

	constructor(description: string, themeService: IThemeService, styleSheet: GlobalStyleSheet | RefCountedStyleSheet, providerArgs: ProviderArguments) {
		consoleObservableLogger.debug(`>>> Entering constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs})`);
		this.description = description;

		this._styleSheet = styleSheet;
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.description → ${this.description}`);
		this._styleSheet.ref();
		this.refCount = 0;
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this._styleSheet → ${this._styleSheet}`);

		const createCSSRules = (type: ModelDecorationCSSRuleType) => {
			consoleObservableLogger.debug(`>>> Entering createCSSRules(type=${type})`);
			const rules = new DecorationCSSRules(type, providerArgs, themeService);
			consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.refCount → ${this.refCount}`);
			this._disposables.add(rules);
			consoleObservableLogger.debug(`createCSSRules(type=${type}): rules → ${rules}`);
			if (rules.hasContent) {
			consoleObservableLogger.debug(`<<< Exiting createCSSRules(type=${type})`);
				return rules.className;
			}
			return undefined;
		};
		const createInlineCSSRules = (type: ModelDecorationCSSRuleType) => {
			consoleObservableLogger.debug(`>>> Entering createInlineCSSRules(type=${type})`);
			const rules = new DecorationCSSRules(type, providerArgs, themeService);
			this._disposables.add(rules);
			consoleObservableLogger.debug(`createInlineCSSRules(type=${type}): rules → ${rules}`);
			if (rules.hasContent) {
			consoleObservableLogger.debug(`<<< Exiting createInlineCSSRules(type=${type})`);
				return { className: rules.className, hasLetterSpacing: rules.hasLetterSpacing };
			}
			return null;
		};

		this.className = createCSSRules(ModelDecorationCSSRuleType.ClassName);
		const inlineData = createInlineCSSRules(ModelDecorationCSSRuleType.InlineClassName);
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): inlineData → ${inlineData}`);
		if (inlineData) {
			this.inlineClassName = inlineData.className;
			this.inlineClassNameAffectsLetterSpacing = inlineData.hasLetterSpacing;
			consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.inlineClassName → ${this.inlineClassName}`);
		}
		this.beforeContentClassName = createCSSRules(ModelDecorationCSSRuleType.BeforeContentClassName);
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.inlineClassNameAffectsLetterSpacing → ${this.inlineClassNameAffectsLetterSpacing}`);
		this.afterContentClassName = createCSSRules(ModelDecorationCSSRuleType.AfterContentClassName);

		if (providerArgs.options.beforeInjectedText && providerArgs.options.beforeInjectedText.contentText) {
			const beforeInlineData = createInlineCSSRules(ModelDecorationCSSRuleType.BeforeInjectedTextClassName);
			consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): beforeInlineData → ${beforeInlineData}`);
			this.beforeInjectedText = {
				content: providerArgs.options.beforeInjectedText.contentText,
				inlineClassName: beforeInlineData?.className,
				inlineClassNameAffectsLetterSpacing: beforeInlineData?.hasLetterSpacing || providerArgs.options.beforeInjectedText.affectsLetterSpacing
			};
		}

		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.beforeInjectedText → ${this.beforeInjectedText}`);
		if (providerArgs.options.afterInjectedText && providerArgs.options.afterInjectedText.contentText) {
			const afterInlineData = createInlineCSSRules(ModelDecorationCSSRuleType.AfterInjectedTextClassName);
			consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): afterInlineData → ${afterInlineData}`);
			this.afterInjectedText = {
				content: providerArgs.options.afterInjectedText.contentText,
				inlineClassName: afterInlineData?.className,
				inlineClassNameAffectsLetterSpacing: afterInlineData?.hasLetterSpacing || providerArgs.options.afterInjectedText.affectsLetterSpacing
			};
		}

		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.afterInjectedText → ${this.afterInjectedText}`);
		this.glyphMarginClassName = createCSSRules(ModelDecorationCSSRuleType.GlyphMarginClassName);

		const options = providerArgs.options;
		this.isWholeLine = Boolean(options.isWholeLine);
		this.lineHeight = options.lineHeight;
		this.fontFamily = options.fontFamily;
		this.fontSize = options.fontSize;
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.lineHeight → ${this.lineHeight}`);
		this.fontWeight = options.fontWeight;
		this.fontStyle = options.fontStyle;
		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.fontFamily → ${this.fontFamily}`);
		this.stickiness = options.rangeBehavior;

		consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.fontSize → ${this.fontSize}`);
		const lightOverviewRulerColor = options.light && options.light.overviewRulerColor || options.overviewRulerColor;
		const darkOverviewRulerColor = options.dark && options.dark.overviewRulerColor || options.overviewRulerColor;
		if (
			typeof lightOverviewRulerColor !== 'undefined'
			|| typeof darkOverviewRulerColor !== 'undefined'
		) {
			consoleObservableLogger.debug(`constructor(description=${description},themeService=${themeService},styleSheet=${styleSheet},providerArgs=${providerArgs}): this.stickiness → ${this.stickiness}`);
			this.overviewRuler = {
				color: lightOverviewRulerColor || darkOverviewRulerColor,
				darkColor: darkOverviewRulerColor || lightOverviewRulerColor,
				position: options.overviewRulerLane || OverviewRulerLane.Center
			};
		}
	}

	public getOptions(codeEditorService: AbstractCodeEditorService, writable: boolean): IModelDecorationOptions {
		if (!writable) {
			return this;
		}

		return {
			description: this.description,
			inlineClassName: this.inlineClassName,
			beforeContentClassName: this.beforeContentClassName,
			afterContentClassName: this.afterContentClassName,
			className: this.className,
			glyphMarginClassName: this.glyphMarginClassName,
			isWholeLine: this.isWholeLine,
			lineHeight: this.lineHeight,
			fontFamily: this.fontFamily,
			fontSize: this.fontSize,
			fontWeight: this.fontWeight,
			fontStyle: this.fontStyle,
			overviewRuler: this.overviewRuler,
			stickiness: this.stickiness,
			before: this.beforeInjectedText,
			after: this.afterInjectedText
		};
	}

	public resolveDecorationCSSRules(): CSSRuleList {
		return this._styleSheet.sheet.rules;
	}

	public dispose(): void {
		this._disposables.dispose();
		this._styleSheet.unref();
		consoleObservableLogger.debug(`dispose(): this._hasContent → ${this._hasContent}`);
		consoleObservableLogger.debug(`dispose(): this._themeListener → ${this._themeListener}`);
	}
}


export const _CSS_MAP: { [prop: string]: string } = {
	color: 'color:{0} !important;',
	opacity: 'opacity:{0};',
	backgroundColor: 'background-color:{0};',

	outline: 'outline:{0};',
	outlineColor: 'outline-color:{0};',
	outlineStyle: 'outline-style:{0};',
	outlineWidth: 'outline-width:{0};',

	border: 'border:{0};',
	borderColor: 'border-color:{0};',
	borderRadius: 'border-radius:{0};',
	borderSpacing: 'border-spacing:{0};',
	borderStyle: 'border-style:{0};',
	borderWidth: 'border-width:{0};',

	fontStyle: 'font-style:{0};',
	fontWeight: 'font-weight:{0};',
	fontSize: 'font-size:{0};',
	fontFamily: 'font-family:{0};',
	textDecoration: 'text-decoration:{0};',
	cursor: 'cursor:{0};',
	letterSpacing: 'letter-spacing:{0};',

	gutterIconPath: 'background:{0} center center no-repeat;',
	gutterIconSize: 'background-size:{0};',

	contentText: 'content:\'{0}\';',
	contentIconPath: 'content:{0};',
	margin: 'margin:{0};',
	padding: 'padding:{0};',
	width: 'width:{0};',
	height: 'height:{0};',

	verticalAlign: 'vertical-align:{0};',
};


class DecorationCSSRules {

	private _theme: IColorTheme;
	private readonly _className: string;
	private readonly _unThemedSelector: string;
	private _hasContent: boolean;
	private _hasLetterSpacing: boolean;
	private readonly _ruleType: ModelDecorationCSSRuleType;
	private _themeListener: IDisposable | null;
	private readonly _providerArgs: ProviderArguments;
	private _usesThemeColors: boolean;

	constructor(ruleType: ModelDecorationCSSRuleType, providerArgs: ProviderArguments, themeService: IThemeService) {
		consoleObservableLogger.debug(`>>> Entering constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService})`);
		this._theme = themeService.getColorTheme();
		this._ruleType = ruleType;
		this._providerArgs = providerArgs;
		this._usesThemeColors = false;
		this._hasContent = false;
		consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._ruleType → ${this._ruleType}`);
		this._hasLetterSpacing = false;

		consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._providerArgs → ${this._providerArgs}`);
		let className = CSSNameHelper.getClassName(this._providerArgs.key, ruleType);
		if (this._providerArgs.parentTypeKey) {
			className = className + ' ' + CSSNameHelper.getClassName(this._providerArgs.parentTypeKey, ruleType);
		}
		this._className = className;
		consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._usesThemeColors → ${this._usesThemeColors}`);
		consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._hasContent → ${this._hasContent}`);

		this._unThemedSelector = CSSNameHelper.getSelector(this._providerArgs.key, this._providerArgs.parentTypeKey, ruleType);

		this._buildCSS();
		consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._hasLetterSpacing → ${this._hasLetterSpacing}`);

		if (this._usesThemeColors) {
			consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._className → ${this._className}`);
			this._themeListener = themeService.onDidColorThemeChange(theme => {
				this._theme = themeService.getColorTheme();
				this._removeCSS();
				this._buildCSS();
			});
		} else {
			this._themeListener = null;
			consoleObservableLogger.debug(`constructor(ruleType=${ruleType},providerArgs=${providerArgs},themeService=${themeService}): this._themeListener → ${this._themeListener}`);
		}
	}

	public dispose() {
		if (this._hasContent) {
			this._removeCSS();
			this._hasContent = false;
		}
		if (this._themeListener) {
			this._themeListener.dispose();
			this._themeListener = null;
		}
	}

	public get hasContent(): boolean {
		return this._hasContent;
	}

	public get hasLetterSpacing(): boolean {
		return this._hasLetterSpacing;
	}

	public get className(): string {
		return this._className;
	}

	private _buildCSS(): void {
		const options = this._providerArgs.options;
		let unthemedCSS: string, lightCSS: string, darkCSS: string;
		switch (this._ruleType) {
			case ModelDecorationCSSRuleType.ClassName:
				unthemedCSS = this.getCSSTextForModelDecorationClassName(options);
				lightCSS = this.getCSSTextForModelDecorationClassName(options.light);
				darkCSS = this.getCSSTextForModelDecorationClassName(options.dark);
				break;
			case ModelDecorationCSSRuleType.InlineClassName:
				unthemedCSS = this.getCSSTextForModelDecorationInlineClassName(options);
				lightCSS = this.getCSSTextForModelDecorationInlineClassName(options.light);
				darkCSS = this.getCSSTextForModelDecorationInlineClassName(options.dark);
				break;
			case ModelDecorationCSSRuleType.GlyphMarginClassName:
				unthemedCSS = this.getCSSTextForModelDecorationGlyphMarginClassName(options);
				lightCSS = this.getCSSTextForModelDecorationGlyphMarginClassName(options.light);
				darkCSS = this.getCSSTextForModelDecorationGlyphMarginClassName(options.dark);
				break;
			case ModelDecorationCSSRuleType.BeforeContentClassName:
				unthemedCSS = this.getCSSTextForModelDecorationContentClassName(options.before);
				lightCSS = this.getCSSTextForModelDecorationContentClassName(options.light && options.light.before);
				darkCSS = this.getCSSTextForModelDecorationContentClassName(options.dark && options.dark.before);
				break;
			case ModelDecorationCSSRuleType.AfterContentClassName:
				unthemedCSS = this.getCSSTextForModelDecorationContentClassName(options.after);
				lightCSS = this.getCSSTextForModelDecorationContentClassName(options.light && options.light.after);
				darkCSS = this.getCSSTextForModelDecorationContentClassName(options.dark && options.dark.after);
				break;
			case ModelDecorationCSSRuleType.BeforeInjectedTextClassName:
				unthemedCSS = this.getCSSTextForModelDecorationContentClassName(options.beforeInjectedText);
				lightCSS = this.getCSSTextForModelDecorationContentClassName(options.light && options.light.beforeInjectedText);
				darkCSS = this.getCSSTextForModelDecorationContentClassName(options.dark && options.dark.beforeInjectedText);
				break;
			case ModelDecorationCSSRuleType.AfterInjectedTextClassName:
				unthemedCSS = this.getCSSTextForModelDecorationContentClassName(options.afterInjectedText);
				lightCSS = this.getCSSTextForModelDecorationContentClassName(options.light && options.light.afterInjectedText);
				darkCSS = this.getCSSTextForModelDecorationContentClassName(options.dark && options.dark.afterInjectedText);
				break;
			default:
				throw new Error('Unknown rule type: ' + this._ruleType);
		}
		const sheet = this._providerArgs.styleSheet;

		let hasContent = false;
		if (unthemedCSS.length > 0) {
			sheet.insertRule(this._unThemedSelector, unthemedCSS);
			hasContent = true;
		}
		if (lightCSS.length > 0) {
			sheet.insertRule(`.vs${this._unThemedSelector}, .hc-light${this._unThemedSelector}`, lightCSS);
			hasContent = true;
		}
		if (darkCSS.length > 0) {
			sheet.insertRule(`.vs-dark${this._unThemedSelector}, .hc-black${this._unThemedSelector}`, darkCSS);
			hasContent = true;
		}
		this._hasContent = hasContent;
		consoleObservableLogger.debug(`_buildCSS(): hasContent → ${hasContent}`);
	}

	private _removeCSS(): void {
		consoleObservableLogger.debug('>>> Entering _removeCSS()');
		this._providerArgs.styleSheet.removeRulesContainingSelector(this._unThemedSelector);
		consoleObservableLogger.debug('<<< Exiting _removeCSS()');
	}

	/**
	 * Build the CSS for decorations styled via `className`.
	 */
	private getCSSTextForModelDecorationClassName(opts: IThemeDecorationRenderOptions | undefined): string {
		if (!opts) {
			consoleObservableLogger.debug(`>>> Entering getCSSTextForModelDecorationClassName(opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting getCSSTextForModelDecorationClassName(opts=${opts})`);
			return '';
		}
		const cssTextArr: string[] = [];
		this.collectCSSText(opts, ['backgroundColor'], cssTextArr);
		this.collectCSSText(opts, ['outline', 'outlineColor', 'outlineStyle', 'outlineWidth'], cssTextArr);
		this.collectBorderSettingsCSSText(opts, cssTextArr);
		return cssTextArr.join('');
	}

	/**
	 * Build the CSS for decorations styled via `inlineClassName`.
	 */
	private getCSSTextForModelDecorationInlineClassName(opts: IThemeDecorationRenderOptions | undefined): string {
		if (!opts) {
			consoleObservableLogger.debug(`>>> Entering getCSSTextForModelDecorationInlineClassName(opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting getCSSTextForModelDecorationInlineClassName(opts=${opts})`);
			return '';
		}
		const cssTextArr: string[] = [];
		this.collectCSSText(opts, ['fontStyle', 'fontWeight', 'fontFamily', 'fontSize', 'textDecoration', 'cursor', 'color', 'opacity', 'letterSpacing'], cssTextArr);
		if (opts.letterSpacing) {
			this._hasLetterSpacing = true;
		}
		consoleObservableLogger.debug(`getCSSTextForModelDecorationInlineClassName(opts=${opts}): this._hasLetterSpacing → ${this._hasLetterSpacing}`);
		return cssTextArr.join('');
	}

	/**
	 * Build the CSS for decorations styled before or after content.
	 */
	private getCSSTextForModelDecorationContentClassName(opts: IContentDecorationRenderOptions | undefined): string {
		if (!opts) {
			consoleObservableLogger.debug(`>>> Entering getCSSTextForModelDecorationContentClassName(opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting getCSSTextForModelDecorationContentClassName(opts=${opts})`);
			return '';
		}
		const cssTextArr: string[] = [];

		if (typeof opts !== 'undefined') {
			this.collectBorderSettingsCSSText(opts, cssTextArr);
			if (typeof opts.contentIconPath !== 'undefined') {
				cssTextArr.push(strings.format(_CSS_MAP.contentIconPath, cssJs.asCSSUrl(URI.revive(opts.contentIconPath))));
			}
			if (typeof opts.contentText === 'string') {
				const truncated = opts.contentText.match(/^.*$/m)![0]; // only take first line
				consoleObservableLogger.debug(`getCSSTextForModelDecorationContentClassName(opts=${opts}): truncated → ${truncated}`);
				const escaped = truncated.replace(/['\\]/g, '\\$&');

				cssTextArr.push(strings.format(_CSS_MAP.contentText, escaped));
			}
			this.collectCSSText(opts, ['verticalAlign', 'fontStyle', 'fontWeight', 'fontSize', 'fontFamily', 'textDecoration', 'color', 'opacity', 'backgroundColor', 'margin', 'padding'], cssTextArr);
			if (this.collectCSSText(opts, ['width', 'height'], cssTextArr)) {
				cssTextArr.push('display:inline-block;');
			}
		}

		return cssTextArr.join('');
	}

	/**
	 * Build the CSS for decorations styled via `glyphMarginClassName`.
	 */
	private getCSSTextForModelDecorationGlyphMarginClassName(opts: IThemeDecorationRenderOptions | undefined): string {
		if (!opts) {
			consoleObservableLogger.debug(`>>> Entering getCSSTextForModelDecorationGlyphMarginClassName(opts=${opts})`);
			consoleObservableLogger.debug(`<<< Exiting getCSSTextForModelDecorationGlyphMarginClassName(opts=${opts})`);
			return '';
		}
		const cssTextArr: string[] = [];

		if (typeof opts.gutterIconPath !== 'undefined') {
			cssTextArr.push(strings.format(_CSS_MAP.gutterIconPath, cssJs.asCSSUrl(URI.revive(opts.gutterIconPath))));
			if (typeof opts.gutterIconSize !== 'undefined') {
				cssTextArr.push(strings.format(_CSS_MAP.gutterIconSize, opts.gutterIconSize));
			}
		}

		return cssTextArr.join('');
	}

	private collectBorderSettingsCSSText(opts: unknown, cssTextArr: string[]): boolean {
		if (this.collectCSSText(opts, ['border', 'borderColor', 'borderRadius', 'borderSpacing', 'borderStyle', 'borderWidth'], cssTextArr)) {
			consoleObservableLogger.debug(`>>> Entering collectBorderSettingsCSSText(opts=${opts},cssTextArr=${cssTextArr})`);
			consoleObservableLogger.debug(`<<< Exiting collectBorderSettingsCSSText(opts=${opts},cssTextArr=${cssTextArr})`);
			cssTextArr.push(strings.format('box-sizing: border-box;'));
			return true;
		}
		return false;
	}

	private collectCSSText(opts: unknown, properties: string[], cssTextArr: string[]): boolean {
		const lenBefore = cssTextArr.length;
		for (const property of properties) {
			consoleObservableLogger.debug(`>>> Entering collectCSSText(opts=${opts},properties=${properties},cssTextArr=${cssTextArr})`);
			const value = this.resolveValue((opts as Record<string, unknown>)[property] as string | ThemeColor);
			if (typeof value === 'string') {
				consoleObservableLogger.debug(`collectCSSText(opts=${opts},properties=${properties},cssTextArr=${cssTextArr}): value → ${value}`);
				cssTextArr.push(strings.format(_CSS_MAP[property], value));
			consoleObservableLogger.debug(`<<< Exiting collectCSSText(opts=${opts},properties=${properties},cssTextArr=${cssTextArr})`);
			}
		}
		return cssTextArr.length !== lenBefore;
	}

	private resolveValue(value: string | ThemeColor): string {
		if (isThemeColor(value)) {
			consoleObservableLogger.debug(`>>> Entering resolveValue(value=${value})`);
			this._usesThemeColors = true;
			const color = this._theme.getColor(value.id);
			consoleObservableLogger.debug(`resolveValue(value=${value}): this._usesThemeColors → ${this._usesThemeColors}`);
			if (color) {
				consoleObservableLogger.debug(`resolveValue(value=${value}): color → ${color}`);
				return color.toString();
			consoleObservableLogger.debug(`<<< Exiting resolveValue(value=${value})`);
			}
			return 'transparent';
		}
		return value;
	}
}

const enum ModelDecorationCSSRuleType {
	ClassName = 0,
	InlineClassName = 1,
	GlyphMarginClassName = 2,
	BeforeContentClassName = 3,
	AfterContentClassName = 4,
	BeforeInjectedTextClassName = 5,
	AfterInjectedTextClassName = 6,
}

class CSSNameHelper {

	public static getClassName(key: string, type: ModelDecorationCSSRuleType): string {
		consoleObservableLogger.debug(`>>> Entering getClassName(key=${key},type=${type})`);
		consoleObservableLogger.debug(`<<< Exiting getClassName(key=${key},type=${type})`);
		return 'ced-' + key + '-' + type;
	}

	public static getSelector(key: string, parentKey: string | undefined, ruleType: ModelDecorationCSSRuleType): string {
		let selector = '.monaco-editor .' + this.getClassName(key, ruleType);
		consoleObservableLogger.debug(`getSelector(key=${key},parentKey=${parentKey},ruleType=${ruleType}): selector → ${selector}`);
		if (parentKey) {
			consoleObservableLogger.debug(`>>> Entering getSelector(key=${key},parentKey=${parentKey},ruleType=${ruleType})`);
			consoleObservableLogger.debug(`<<< Exiting getSelector(key=${key},parentKey=${parentKey},ruleType=${ruleType})`);
			selector = selector + '.' + this.getClassName(parentKey, ruleType);
		}
		if (ruleType === ModelDecorationCSSRuleType.BeforeContentClassName) {
			selector += '::before';
		} else if (ruleType === ModelDecorationCSSRuleType.AfterContentClassName) {
			selector += '::after';
		}
		return selector;
	}
}
