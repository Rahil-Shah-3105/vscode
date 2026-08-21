consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../base/common/lifecycle.js';
import { URI } from '../../../base/common/uri.js';
import { LanguagesRegistry } from './languagesRegistry.js';
import { ILanguageNameIdPair, ILanguageSelection, ILanguageService, ILanguageIcon, ILanguageExtensionPoint } from '../languages/language.js';
import { ILanguageIdCodec, TokenizationRegistry } from '../languages.js';
import { PLAINTEXT_LANGUAGE_ID } from '../languages/modesRegistry.js';
import { IObservable, observableFromEvent } from '../../../base/common/observable.js';

export class LanguageService extends Disposable implements ILanguageService {
	public _serviceBrand: undefined;

	static instanceCount = 0;

	private readonly _onDidRequestBasicLanguageFeatures = this._register(new Emitter<string>());
	public readonly onDidRequestBasicLanguageFeatures = this._onDidRequestBasicLanguageFeatures.event;

	private readonly _onDidRequestRichLanguageFeatures = this._register(new Emitter<string>());
	public readonly onDidRequestRichLanguageFeatures = this._onDidRequestRichLanguageFeatures.event;

	protected readonly _onDidChange = this._register(new Emitter<void>({ leakWarningThreshold: 200, leakWarningName: 'LanguageService._onDidChange' /* https://github.com/microsoft/vscode/issues/119968 */ }));
	public readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly _requestedBasicLanguages = new Set<string>();
	private readonly _requestedRichLanguages = new Set<string>();

	protected readonly _registry: LanguagesRegistry;
	public readonly languageIdCodec: ILanguageIdCodec;

	constructor(warnOnOverwrite = false) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(warnOnOverwrite=${warnOnOverwrite})`);
		LanguageService.instanceCount++;
		this._registry = this._register(new LanguagesRegistry(true, warnOnOverwrite));
		this.languageIdCodec = this._registry.languageIdCodec;
		this._register(this._registry.onDidChange(() => this._onDidChange.fire()));
		consoleObservableLogger.debug(`constructor(warnOnOverwrite=${warnOnOverwrite}): this.languageIdCodec → ${this.languageIdCodec}`);
	}

	public override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		LanguageService.instanceCount--;
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}

	public registerLanguage(def: ILanguageExtensionPoint): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerLanguage(def=${def})`);
		consoleObservableLogger.debug(`<<< Exiting registerLanguage(def=${def})`);
		return this._registry.registerLanguage(def);
	}

	public isRegisteredLanguageId(languageId: string | null | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering isRegisteredLanguageId(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting isRegisteredLanguageId(languageId=${languageId})`);
		return this._registry.isRegisteredLanguageId(languageId);
	}

	public getRegisteredLanguageIds(): string[] {
		consoleObservableLogger.debug('>>> Entering getRegisteredLanguageIds()');
		consoleObservableLogger.debug('<<< Exiting getRegisteredLanguageIds()');
		return this._registry.getRegisteredLanguageIds();
	}

	public getSortedRegisteredLanguageNames(): ILanguageNameIdPair[] {
		consoleObservableLogger.debug('>>> Entering getSortedRegisteredLanguageNames()');
		consoleObservableLogger.debug('<<< Exiting getSortedRegisteredLanguageNames()');
		return this._registry.getSortedRegisteredLanguageNames();
	}

	public getLanguageName(languageId: string): string | null {
		consoleObservableLogger.debug(`>>> Entering getLanguageName(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguageName(languageId=${languageId})`);
		return this._registry.getLanguageName(languageId);
	}

	public getMimeType(languageId: string): string | null {
		consoleObservableLogger.debug(`>>> Entering getMimeType(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getMimeType(languageId=${languageId})`);
		return this._registry.getMimeType(languageId);
	}

	public getIcon(languageId: string): ILanguageIcon | null {
		consoleObservableLogger.debug(`>>> Entering getIcon(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getIcon(languageId=${languageId})`);
		return this._registry.getIcon(languageId);
	}

	public getExtensions(languageId: string): ReadonlyArray<string> {
		consoleObservableLogger.debug(`>>> Entering getExtensions(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getExtensions(languageId=${languageId})`);
		return this._registry.getExtensions(languageId);
	}

	public getFilenames(languageId: string): ReadonlyArray<string> {
		consoleObservableLogger.debug(`>>> Entering getFilenames(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getFilenames(languageId=${languageId})`);
		return this._registry.getFilenames(languageId);
	}

	public getConfigurationFiles(languageId: string): ReadonlyArray<URI> {
		consoleObservableLogger.debug(`>>> Entering getConfigurationFiles(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getConfigurationFiles(languageId=${languageId})`);
		return this._registry.getConfigurationFiles(languageId);
	}

	public getLanguageIdByLanguageName(languageName: string): string | null {
		consoleObservableLogger.debug(`>>> Entering getLanguageIdByLanguageName(languageName=${languageName})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguageIdByLanguageName(languageName=${languageName})`);
		return this._registry.getLanguageIdByLanguageName(languageName);
	}

	public getLanguageIdByMimeType(mimeType: string | null | undefined): string | null {
		consoleObservableLogger.debug(`>>> Entering getLanguageIdByMimeType(mimeType=${mimeType})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguageIdByMimeType(mimeType=${mimeType})`);
		return this._registry.getLanguageIdByMimeType(mimeType);
	}

	public guessLanguageIdByFilepathOrFirstLine(resource: URI | null, firstLine?: string): string | null {
		consoleObservableLogger.debug(`>>> Entering guessLanguageIdByFilepathOrFirstLine(resource=${resource},firstLine=${firstLine})`);
		const languageIds = this._registry.guessLanguageIdByFilepathOrFirstLine(resource, firstLine);
		consoleObservableLogger.debug(`guessLanguageIdByFilepathOrFirstLine(resource=${resource},firstLine=${firstLine}): languageIds → ${languageIds}`);
		consoleObservableLogger.debug(`<<< Exiting guessLanguageIdByFilepathOrFirstLine(resource=${resource},firstLine=${firstLine})`);
		return languageIds.at(0) ?? null;
	}

	public createById(languageId: string | null | undefined): ILanguageSelection {
		return new LanguageSelection(this.onDidChange, () => {
		consoleObservableLogger.debug(`>>> Entering createById(languageId=${languageId})`);
			return this._createAndGetLanguageIdentifier(languageId);
		});
	}

	public createByMimeType(mimeType: string | null | undefined): ILanguageSelection {
		return new LanguageSelection(this.onDidChange, () => {
		consoleObservableLogger.debug(`>>> Entering createByMimeType(mimeType=${mimeType})`);
			const languageId = this.getLanguageIdByMimeType(mimeType);
			return this._createAndGetLanguageIdentifier(languageId);
		});
	}

	public createByFilepathOrFirstLine(resource: URI | null, firstLine?: string): ILanguageSelection {
		return new LanguageSelection(this.onDidChange, () => {
		consoleObservableLogger.debug(`>>> Entering createByFilepathOrFirstLine(resource=${resource},firstLine=${firstLine})`);
			const languageId = this.guessLanguageIdByFilepathOrFirstLine(resource, firstLine);
			return this._createAndGetLanguageIdentifier(languageId);
		});
	}

	private _createAndGetLanguageIdentifier(languageId: string | null | undefined): string {
		if (!languageId || !this.isRegisteredLanguageId(languageId)) {
			consoleObservableLogger.debug(`>>> Entering _createAndGetLanguageIdentifier(languageId=${languageId})`);
			// Fall back to plain text if language is unknown
			consoleObservableLogger.debug(`<<< Exiting _createAndGetLanguageIdentifier(languageId=${languageId})`);
			languageId = PLAINTEXT_LANGUAGE_ID;
		}

		return languageId;
	}

	public requestBasicLanguageFeatures(languageId: string): void {
		if (!this._requestedBasicLanguages.has(languageId)) {
			consoleObservableLogger.debug(`>>> Entering requestBasicLanguageFeatures(languageId=${languageId})`);
			this._requestedBasicLanguages.add(languageId);
			this._onDidRequestBasicLanguageFeatures.fire(languageId);
			consoleObservableLogger.debug(`<<< Exiting requestBasicLanguageFeatures(languageId=${languageId})`);
		}
	}

	public requestRichLanguageFeatures(languageId: string): void {
		if (!this._requestedRichLanguages.has(languageId)) {
			consoleObservableLogger.debug(`>>> Entering requestRichLanguageFeatures(languageId=${languageId})`);
			this._requestedRichLanguages.add(languageId);

			// Ensure basic features are requested
			this.requestBasicLanguageFeatures(languageId);

			// Ensure tokenizers are created
			TokenizationRegistry.getOrCreate(languageId);

			this._onDidRequestRichLanguageFeatures.fire(languageId);
			consoleObservableLogger.debug(`<<< Exiting requestRichLanguageFeatures(languageId=${languageId})`);
		}
	}
}

class LanguageSelection implements ILanguageSelection {
	private readonly _value: IObservable<string>;
	public readonly onDidChange: Event<string>;

	constructor(onDidChangeLanguages: Event<void>, selector: () => string) {
		this._value = observableFromEvent(this, onDidChangeLanguages, () => selector());
		this.onDidChange = Event.fromObservable(this._value);
	}

	public get languageId(): string {
		return this._value.get();
	}
}
