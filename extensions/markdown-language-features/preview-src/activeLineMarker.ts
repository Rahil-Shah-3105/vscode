const logger = new VsCodeOutputLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { getElementsForSourceLine } from './scroll-sync';

export class ActiveLineMarker {
	#current: HTMLElement | undefined;

	onDidChangeTextEditorSelection(line: number, documentVersion: number) {
		logger.debug(`>>> Entering onDidChangeTextEditorSelection(line=${line},documentVersion=${documentVersion})`);
		const { previous } = getElementsForSourceLine(line, documentVersion);
		this.#update(previous && (previous.codeElement || previous.element));
		logger.debug(`<<< Exiting onDidChangeTextEditorSelection(line=${line},documentVersion=${documentVersion})`);
	}

	#update(before: HTMLElement | undefined) {
		logger.debug(`>>> Entering update(before=${before})`);
		this.#unmarkActiveElement(this.#current);
		this.#markActiveElement(before);
		this.#current = before;
		logger.debug(`<<< Exiting update(before=${before})`);
	}

	#unmarkActiveElement(element: HTMLElement | undefined) {
		logger.debug(`>>> Entering unmarkActiveElement(element=${element})`);
		if (!element) {
			return;
		}
		element.classList.toggle('code-active-line', false);
		logger.debug(`<<< Exiting unmarkActiveElement(element=${element})`);
	}

	#markActiveElement(element: HTMLElement | undefined) {
		logger.debug(`>>> Entering markActiveElement(element=${element})`);
		if (!element) {
			return;
		}

		element.classList.toggle('code-active-line', true);
		logger.debug(`<<< Exiting markActiveElement(element=${element})`);
	}
}
