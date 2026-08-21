/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Parser, Language, Query } from '@vscode/tree-sitter-wasm';
consoleObservableLogger = new ConsoleObservableLogger();
import { IReader } from '../../../base/common/observable.js';
import { ITreeSitterLibraryService } from '../../../editor/common/services/treeSitter/treeSitterLibraryService.js';

export class StandaloneTreeSitterLibraryService implements ITreeSitterLibraryService {
	readonly _serviceBrand: undefined;

	getParserClass(): Promise<typeof Parser> {
		consoleObservableLogger.debug('>>> Entering getParserClass()');
		consoleObservableLogger.debug('<<< Exiting getParserClass()');
		throw new Error('not implemented in StandaloneTreeSitterLibraryService');
	}

	supportsLanguage(languageId: string, reader: IReader | undefined): boolean {
		consoleObservableLogger.debug(`>>> Entering supportsLanguage(languageId=${languageId},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting supportsLanguage(languageId=${languageId},reader=${reader})`);
		return false;
	}

	getLanguage(languageId: string, ignoreSupportsCheck: boolean, reader: IReader | undefined): Language | undefined {
		consoleObservableLogger.debug(`>>> Entering getLanguage(languageId=${languageId},ignoreSupportsCheck=${ignoreSupportsCheck},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguage(languageId=${languageId},ignoreSupportsCheck=${ignoreSupportsCheck},reader=${reader})`);
		return undefined;
	}

	async getLanguagePromise(languageId: string): Promise<Language | undefined> {
		consoleObservableLogger.debug(`>>> Entering getLanguagePromise(languageId=${languageId})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguagePromise(languageId=${languageId})`);
		return undefined;
	}

	getInjectionQueries(languageId: string, reader: IReader | undefined): Query | null | undefined {
		consoleObservableLogger.debug(`>>> Entering getInjectionQueries(languageId=${languageId},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getInjectionQueries(languageId=${languageId},reader=${reader})`);
		return null;
	}

	getHighlightingQueries(languageId: string, reader: IReader | undefined): Query | null | undefined {
		consoleObservableLogger.debug(`>>> Entering getHighlightingQueries(languageId=${languageId},reader=${reader})`);
		consoleObservableLogger.debug(`<<< Exiting getHighlightingQueries(languageId=${languageId},reader=${reader})`);
		return null;
	}

	async createQuery(language: Language, querySource: string): Promise<Query> {
		consoleObservableLogger.debug(`>>> Entering createQuery(language=${language},querySource=${querySource})`);
		consoleObservableLogger.debug(`<<< Exiting createQuery(language=${language},querySource=${querySource})`);
		throw new Error('not implemented in StandaloneTreeSitterLibraryService');
	}
}
