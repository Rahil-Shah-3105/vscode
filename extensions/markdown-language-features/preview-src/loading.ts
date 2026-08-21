const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { MessagePoster } from './messaging';

export class StyleLoadingMonitor {
	readonly #unloadedStyles: string[] = [];
	#finishedLoading: boolean = false;

	#poster?: MessagePoster;

	constructor() {
		logger.debug('>>> Entering constructor()');
		const onStyleLoadError = (event: Event | string) => {
			logger.debug(`>>> Entering onStyleLoadError(event=${event})`);
			if (!(event instanceof Event)) {
				return;
			}
			const source = (event.target as HTMLElement | null)?.dataset.source;
			logger.debug(`onStyleLoadError(event=${event}): source → ${source}`);
			if (source) {
				this.#unloadedStyles.push(source);
			}
			logger.debug(`<<< Exiting onStyleLoadError(event=${event})`);
		};

		window.addEventListener('DOMContentLoaded', () => {
			for (const link of document.getElementsByClassName('code-user-style') as HTMLCollectionOf<HTMLElement>) {
				if (link.dataset.source) {
					link.onerror = onStyleLoadError;
					logger.debug(`constructor(): link.onerror → ${link.onerror}`);
				}
			}
		});

		window.addEventListener('load', () => {
			if (!this.#unloadedStyles.length) {
				return;
			}
			this.#finishedLoading = true;
			this.#poster?.postMessage('previewStyleLoadError', { unloadedStyles: this.#unloadedStyles });
		});
		logger.debug('<<< Exiting constructor()');
	}

	public setPoster(poster: MessagePoster): void {
		this.#poster = poster;
		if (this.#finishedLoading) {
			logger.debug(`>>> Entering setPoster(poster=${poster})`);
			poster.postMessage('previewStyleLoadError', { unloadedStyles: this.#unloadedStyles });
			logger.debug(`<<< Exiting setPoster(poster=${poster})`);
		}
	}
}
