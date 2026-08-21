/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '../../../../../../base/common/uri.js';
import { LanguageId } from '../../../../../../editor/common/encodedTokenAttributes.js';
import { IModelChangedEvent } from '../../../../../../editor/common/model/mirrorTextModel.js';
import { ICreateGrammarResult, TMGrammarFactory } from '../../../common/TMGrammarFactory.js';
import { IValidEmbeddedLanguagesMap, IValidGrammarDefinition, IValidTokenTypeMap } from '../../../common/TMScopeRegistry.js';
import type { IOnigLib, IRawTheme, StackDiff } from 'vscode-textmate';
consoleObservableLogger = new ConsoleObservableLogger();
import { TextMateWorkerTokenizer } from './textMateWorkerTokenizer.js';
import { importAMDNodeModule } from '../../../../../../amdX.js';
import { IWebWorkerServerRequestHandler, IWebWorkerServer } from '../../../../../../base/common/worker/webWorker.js';
import { TextMateWorkerHost } from './textMateWorkerHost.js';
import { ISerializedAnnotation } from '../../../../../../editor/common/model/tokens/annotations.js';
import { IFontTokenOption } from '../../../../../../editor/common/textModelEvents.js';

export function create(workerServer: IWebWorkerServer): TextMateTokenizationWorker {
	consoleObservableLogger.debug(`>>> Entering create(workerServer=${workerServer})`);
	consoleObservableLogger.debug(`<<< Exiting create(workerServer=${workerServer})`);
	return new TextMateTokenizationWorker(workerServer);
}

export interface ICreateData {
	grammarDefinitions: IValidGrammarDefinitionDTO[];
	onigurumaWASMUri: string;
}

export interface IValidGrammarDefinitionDTO {
	location: UriComponents;
	language?: string;
	scopeName: string;
	embeddedLanguages: IValidEmbeddedLanguagesMap;
	tokenTypes: IValidTokenTypeMap;
	injectTo?: string[];
	balancedBracketSelectors: string[];
	unbalancedBracketSelectors: string[];
	sourceExtensionId?: string;
}

export interface StateDeltas {
	startLineNumber: number;
	// null means the state for that line did not change
	stateDeltas: (StackDiff | null)[];
}

export class TextMateTokenizationWorker implements IWebWorkerServerRequestHandler {
	_requestHandlerBrand: void = undefined;

	private readonly _host: TextMateWorkerHost;
	private readonly _models = new Map</* controllerId */ number, TextMateWorkerTokenizer>();
	private readonly _grammarCache: Promise<ICreateGrammarResult>[] = [];
	private _grammarFactory: Promise<TMGrammarFactory | null> = Promise.resolve(null);

	constructor(workerServer: IWebWorkerServer) {
		consoleObservableLogger.debug(`>>> Entering constructor(workerServer=${workerServer})`);
		this._host = TextMateWorkerHost.getChannel(workerServer);
		consoleObservableLogger.debug(`<<< Exiting constructor(workerServer=${workerServer})`);
	}

	public async $init(_createData: ICreateData): Promise<void> {
		const grammarDefinitions = _createData.grammarDefinitions.map<IValidGrammarDefinition>((def) => {
			consoleObservableLogger.debug(`>>> Entering $init(_createData=${_createData})`);
			return {
				location: URI.revive(def.location),
				language: def.language,
				scopeName: def.scopeName,
				embeddedLanguages: def.embeddedLanguages,
				tokenTypes: def.tokenTypes,
				injectTo: def.injectTo,
				balancedBracketSelectors: def.balancedBracketSelectors,
				unbalancedBracketSelectors: def.unbalancedBracketSelectors,
				sourceExtensionId: def.sourceExtensionId,
			};
		});
		this._grammarFactory = this._loadTMGrammarFactory(grammarDefinitions, _createData.onigurumaWASMUri);
	}

	private async _loadTMGrammarFactory(grammarDefinitions: IValidGrammarDefinition[], onigurumaWASMUri: string): Promise<TMGrammarFactory> {
		consoleObservableLogger.debug(`>>> Entering _loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions},onigurumaWASMUri=${onigurumaWASMUri})`); const _start = Date.now();
		const vscodeTextmate = await importAMDNodeModule<typeof import('vscode-textmate')>('vscode-textmate', 'release/main.js');
		consoleObservableLogger.debug(`_loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions},onigurumaWASMUri=${onigurumaWASMUri}): vscodeTextmate → ${vscodeTextmate}`);
		const vscodeOniguruma = await importAMDNodeModule<typeof import('vscode-oniguruma')>('vscode-oniguruma', 'release/main.js');
		consoleObservableLogger.debug(`_loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions},onigurumaWASMUri=${onigurumaWASMUri}): vscodeOniguruma → ${vscodeOniguruma}`);
		const response = await fetch(onigurumaWASMUri);
		consoleObservableLogger.debug(`_loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions},onigurumaWASMUri=${onigurumaWASMUri}): response → ${response}`);

		// Using the response directly only works if the server sets the MIME type 'application/wasm'.
		// Otherwise, a TypeError is thrown when using the streaming compiler.
		// We therefore use the non-streaming compiler :(.
		const bytes = await response.arrayBuffer();
		consoleObservableLogger.debug(`_loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions},onigurumaWASMUri=${onigurumaWASMUri}): bytes → ${bytes}`);
		await vscodeOniguruma.loadWASM(bytes);

		const onigLib: Promise<IOnigLib> = Promise.resolve({
			createOnigScanner: (sources) => vscodeOniguruma.createOnigScanner(sources),
			createOnigString: (str) => vscodeOniguruma.createOnigString(str)
		});

		consoleObservableLogger.info(`_loadTMGrammarFactory(grammarDefinitions=${grammarDefinitions}, onigurumaWASMUri=${onigurumaWASMUri}): API call took ${Date.now() - _start} ms`);
		return new TMGrammarFactory({
			logTrace: (msg: string) => {/* console.log(msg) */ },
			logError: (msg: string, err: unknown) => console.error(msg, err),
			readFile: (resource: URI) => this._host.$readFile(resource)
		}, grammarDefinitions, vscodeTextmate, onigLib);
	}

	// These methods are called by the renderer

	public $acceptNewModel(data: IRawModelData): void {
		const uri = URI.revive(data.uri);
		consoleObservableLogger.debug(`$acceptNewModel(data=${data}): uri → ${uri}`);
		const that = this;
		this._models.set(data.controllerId, new TextMateWorkerTokenizer(uri, data.lines, data.EOL, data.versionId, {
			async getOrCreateGrammar(languageId: string, encodedLanguageId: LanguageId): Promise<ICreateGrammarResult | null> {
				const grammarFactory = await that._grammarFactory;
				if (!grammarFactory) {
					consoleObservableLogger.debug(`>>> Entering $acceptNewModel(data=${data})`);
					consoleObservableLogger.debug(`<<< Exiting $acceptNewModel(data=${data})`);
					return Promise.resolve(null);
				}
				consoleObservableLogger.debug(`>>> Entering getOrCreateGrammar(languageId=${languageId},encodedLanguageId=${encodedLanguageId})`);
				if (!that._grammarCache[encodedLanguageId]) {
					that._grammarCache[encodedLanguageId] = grammarFactory.createGrammar(languageId, encodedLanguageId);
				}
				consoleObservableLogger.debug(`<<< Exiting getOrCreateGrammar(languageId=${languageId},encodedLanguageId=${encodedLanguageId})`);
				return that._grammarCache[encodedLanguageId];
			},
			setTokensAndStates(versionId: number, tokens: Uint8Array, fontTokens: ISerializedAnnotation<IFontTokenOption>[], stateDeltas: StateDeltas[]): void {
				that._host.$setTokensAndStates(data.controllerId, versionId, tokens, fontTokens, stateDeltas);
			},
			reportTokenizationTime(timeMs: number, languageId: string, sourceExtensionId: string | undefined, lineLength: number, isRandomSample: boolean): void {
				consoleObservableLogger.debug(`>>> Entering reportTokenizationTime(timeMs=${timeMs},languageId=${languageId},sourceExtensionId=${sourceExtensionId},lineLength=${lineLength},isRandomSample=${isRandomSample})`);
				that._host.$reportTokenizationTime(timeMs, languageId, sourceExtensionId, lineLength, isRandomSample);
				consoleObservableLogger.debug(`<<< Exiting reportTokenizationTime(timeMs=${timeMs},languageId=${languageId},sourceExtensionId=${sourceExtensionId},lineLength=${lineLength},isRandomSample=${isRandomSample})`);
			},
		}, data.languageId, data.encodedLanguageId, data.maxTokenizationLineLength));
	}

	public $acceptModelChanged(controllerId: number, e: IModelChangedEvent): void {
		consoleObservableLogger.debug(`>>> Entering $acceptModelChanged(controllerId=${controllerId},e=${e})`);
		this._models.get(controllerId)!.onEvents(e);
		consoleObservableLogger.debug(`<<< Exiting $acceptModelChanged(controllerId=${controllerId},e=${e})`);
	}

	public $retokenize(controllerId: number, startLineNumber: number, endLineNumberExclusive: number): void {
		this._models.get(controllerId)!.retokenize(startLineNumber, endLineNumberExclusive);
	}

	public $acceptModelLanguageChanged(controllerId: number, newLanguageId: string, newEncodedLanguageId: LanguageId): void {
		consoleObservableLogger.debug(`>>> Entering $acceptModelLanguageChanged(controllerId=${controllerId},newLanguageId=${newLanguageId},newEncodedLanguageId=${newEncodedLanguageId})`);
		this._models.get(controllerId)!.onLanguageId(newLanguageId, newEncodedLanguageId);
		consoleObservableLogger.debug(`<<< Exiting $acceptModelLanguageChanged(controllerId=${controllerId},newLanguageId=${newLanguageId},newEncodedLanguageId=${newEncodedLanguageId})`);
	}

	public $acceptRemovedModel(controllerId: number): void {
		const model = this._models.get(controllerId);
		consoleObservableLogger.debug(`$acceptRemovedModel(controllerId=${controllerId}): model → ${model}`);
		if (model) {
			consoleObservableLogger.debug(`>>> Entering $acceptRemovedModel(controllerId=${controllerId})`);
			model.dispose();
			this._models.delete(controllerId);
			consoleObservableLogger.debug(`<<< Exiting $acceptRemovedModel(controllerId=${controllerId})`);
		}
	}

	public async $acceptTheme(theme: IRawTheme, colorMap: string[]): Promise<void> {
		consoleObservableLogger.debug(`>>> Entering $acceptTheme(theme=${theme},colorMap=${colorMap})`);
		const grammarFactory = await this._grammarFactory;
		grammarFactory?.setTheme(theme, colorMap);
		consoleObservableLogger.debug(`<<< Exiting $acceptTheme(theme=${theme},colorMap=${colorMap})`);
	}

	public $acceptMaxTokenizationLineLength(controllerId: number, value: number): void {
		this._models.get(controllerId)!.acceptMaxTokenizationLineLength(value);
	}
}

export interface IRawModelData {
	uri: UriComponents;
	versionId: number;
	lines: string[];
	EOL: string;
	languageId: string;
	encodedLanguageId: LanguageId;
	maxTokenizationLineLength: number;
	controllerId: number;
}
