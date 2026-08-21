consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { applyFontInfo } from './domFontInfo.js';
import { BareFontInfo } from '../../common/config/fontInfo.js';

export const enum CharWidthRequestType {
	Regular = 0,
	Italic = 1,
	Bold = 2
}

export class CharWidthRequest {

	public readonly chr: string;
	public readonly type: CharWidthRequestType;
	public width: number;

	constructor(chr: string, type: CharWidthRequestType) {
		consoleObservableLogger.debug(`>>> Entering constructor(chr=${chr},type=${type})`);
		this.chr = chr;
		this.type = type;
		this.width = 0;
		consoleObservableLogger.debug(`constructor(chr=${chr},type=${type}): this.chr → ${this.chr}`);
	}

	public fulfill(width: number) {
		consoleObservableLogger.debug(`>>> Entering fulfill(width=${width})`);
		this.width = width;
		consoleObservableLogger.debug(`<<< Exiting fulfill(width=${width})`);
	}
}

class DomCharWidthReader {

	private readonly _bareFontInfo: BareFontInfo;
	private readonly _requests: CharWidthRequest[];

	private _container: HTMLElement | null;
	private _testElements: HTMLSpanElement[] | null;

	constructor(bareFontInfo: BareFontInfo, requests: CharWidthRequest[]) {
		consoleObservableLogger.debug(`>>> Entering constructor(bareFontInfo=${bareFontInfo},requests=${requests})`);
		this._bareFontInfo = bareFontInfo;
		this._requests = requests;

		consoleObservableLogger.debug(`constructor(bareFontInfo=${bareFontInfo},requests=${requests}): this._bareFontInfo → ${this._bareFontInfo}`);
		this._container = null;
		this._testElements = null;
		consoleObservableLogger.debug(`constructor(bareFontInfo=${bareFontInfo},requests=${requests}): this._testElements → ${this._testElements}`);
	}

	public read(targetWindow: Window): void {
		consoleObservableLogger.debug(`>>> Entering read(targetWindow=${targetWindow})`);
		// Create a test container with all these test elements
		this._createDomElements();

		// Add the container to the DOM
		targetWindow.document.body.appendChild(this._container!);

		// Read character widths
		this._readFromDomElements();

		// Remove the container from the DOM
		this._container?.remove();

		this._container = null;
		this._testElements = null;
		consoleObservableLogger.debug(`read(targetWindow=${targetWindow}): this._testElements → ${this._testElements}`);
	}

	private _createDomElements(): void {
		const container = document.createElement('div');
		consoleObservableLogger.debug(`_createDomElements(): container → ${container}`);
		container.style.position = 'absolute';
		container.style.top = '-50000px';
		container.style.width = '50000px';

		const regularDomNode = document.createElement('div');
		consoleObservableLogger.debug(`_createDomElements(): regularDomNode → ${regularDomNode}`);
		applyFontInfo(regularDomNode, this._bareFontInfo);
		container.appendChild(regularDomNode);

		const boldDomNode = document.createElement('div');
		consoleObservableLogger.debug(`_createDomElements(): boldDomNode → ${boldDomNode}`);
		applyFontInfo(boldDomNode, this._bareFontInfo);
		boldDomNode.style.fontWeight = 'bold';
		container.appendChild(boldDomNode);

		const italicDomNode = document.createElement('div');
		consoleObservableLogger.debug(`_createDomElements(): italicDomNode → ${italicDomNode}`);
		applyFontInfo(italicDomNode, this._bareFontInfo);
		italicDomNode.style.fontStyle = 'italic';
		container.appendChild(italicDomNode);

		const testElements: HTMLSpanElement[] = [];
		for (const request of this._requests) {
		consoleObservableLogger.debug('>>> Entering _createDomElements()');

			let parent: HTMLElement;
			if (request.type === CharWidthRequestType.Regular) {
				parent = regularDomNode;
			}
			if (request.type === CharWidthRequestType.Bold) {
				parent = boldDomNode;
			}
			if (request.type === CharWidthRequestType.Italic) {
				parent = italicDomNode;
			}

			parent!.appendChild(document.createElement('br'));

			const testElement = document.createElement('span');
			consoleObservableLogger.debug(`_createDomElements(): testElement → ${testElement}`);
			DomCharWidthReader._render(testElement, request);
			parent!.appendChild(testElement);

			testElements.push(testElement);
		}

		this._container = container;
		this._testElements = testElements;
	}

	private static _render(testElement: HTMLElement, request: CharWidthRequest): void {
		if (request.chr === ' ') {
			consoleObservableLogger.debug(`>>> Entering _render(testElement=${testElement},request=${request})`);
			let htmlString = '\u00a0';
			// Repeat character 256 (2^8) times
			for (let i = 0; i < 8; i++) {
				consoleObservableLogger.debug(`_render(testElement=${testElement},request=${request}): htmlString → ${htmlString}`);
				htmlString += htmlString;
			}
			testElement.innerText = htmlString;
		} else {
			let testString = request.chr;
			// Repeat character 256 (2^8) times
			for (let i = 0; i < 8; i++) {
				testString += testString;
			}
			testElement.textContent = testString;
			consoleObservableLogger.debug(`_render(testElement=${testElement},request=${request}): testElement.textContent → ${testElement.textContent}`);
		}
	}

	private _readFromDomElements(): void {
		for (let i = 0, len = this._requests.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering _readFromDomElements()');
			const request = this._requests[i];
			const testElement = this._testElements![i];

			request.fulfill(testElement.offsetWidth / 256);
			consoleObservableLogger.debug('<<< Exiting _readFromDomElements()');
		}
	}
}

export function readCharWidths(targetWindow: Window, bareFontInfo: BareFontInfo, requests: CharWidthRequest[]): void {
	consoleObservableLogger.debug(`>>> Entering readCharWidths(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo},requests=${requests})`);
	const reader = new DomCharWidthReader(bareFontInfo, requests);
	consoleObservableLogger.debug(`readCharWidths(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo},requests=${requests}): reader → ${reader}`);
	reader.read(targetWindow);
	consoleObservableLogger.debug(`<<< Exiting readCharWidths(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo},requests=${requests})`);
}
