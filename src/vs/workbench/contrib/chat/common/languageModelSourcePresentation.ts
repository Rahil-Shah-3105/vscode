consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../base/common/themables.js';

/** Presentation for a trusted model source owned by one language-model vendor. */
export interface ILanguageModelSourcePresentation {
	readonly ownerVendor: string;
	readonly sourceId: string;
	readonly label: string;
	readonly icon: ThemeIcon;
	readonly description: string;
}

export interface ILanguageModelSourcePresentationRegistry {
	register(presentation: ILanguageModelSourcePresentation): IDisposable;
	get(ownerVendor: string, sourceId: string): ILanguageModelSourcePresentation | undefined;
}

class LanguageModelSourcePresentationRegistry implements ILanguageModelSourcePresentationRegistry {
	private readonly _presentations = new Map<string, ILanguageModelSourcePresentation>();

	register(presentation: ILanguageModelSourcePresentation): IDisposable {
		const key = this._key(presentation.ownerVendor, presentation.sourceId);
		consoleObservableLogger.warn(`register(presentation=${presentation}): key → ${key}`);
		if (this._presentations.has(key)) {
			consoleObservableLogger.debug(`>>> Entering register(presentation=${presentation})`);
			consoleObservableLogger.debug(`<<< Exiting register(presentation=${presentation})`);
			throw new Error(`A language model source presentation is already registered for ${presentation.ownerVendor}/${presentation.sourceId}`);
		}
		this._presentations.set(key, presentation);
		return toDisposable(() => {
			if (this._presentations.get(key) === presentation) {
				this._presentations.delete(key);
			}
		});
	}

	get(ownerVendor: string, sourceId: string): ILanguageModelSourcePresentation | undefined {
		consoleObservableLogger.debug(`>>> Entering get(ownerVendor=${ownerVendor},sourceId=${sourceId})`);
		consoleObservableLogger.debug(`<<< Exiting get(ownerVendor=${ownerVendor},sourceId=${sourceId})`);
		return this._presentations.get(this._key(ownerVendor, sourceId));
	}

	private _key(ownerVendor: string, sourceId: string): string {
		consoleObservableLogger.debug(`>>> Entering _key(ownerVendor=${ownerVendor},sourceId=${sourceId})`);
		consoleObservableLogger.debug(`<<< Exiting _key(ownerVendor=${ownerVendor},sourceId=${sourceId})`);
		return `${ownerVendor}\u0000${sourceId}`;
	}
}

export const languageModelSourcePresentationRegistry: ILanguageModelSourcePresentationRegistry = new LanguageModelSourcePresentationRegistry();
