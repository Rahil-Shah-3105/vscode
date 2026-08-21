/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../base/common/lifecycle.js';
import * as viewEvents from './viewEvents.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class ViewEventHandler extends Disposable {

	private _shouldRender: boolean;

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._shouldRender = true;
		consoleObservableLogger.debug(`constructor(): this._shouldRender → ${this._shouldRender}`);
	}

	public shouldRender(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldRender()');
		consoleObservableLogger.debug('<<< Exiting shouldRender()');
		return this._shouldRender;
	}

	public forceShouldRender(): void {
		consoleObservableLogger.debug('>>> Entering forceShouldRender()');
		consoleObservableLogger.debug(`forceShouldRender(): this._shouldRender → ${this._shouldRender}`);
		this._shouldRender = true;
	}

	protected setShouldRender(): void {
		consoleObservableLogger.debug('>>> Entering setShouldRender()');
		consoleObservableLogger.debug(`setShouldRender(): this._shouldRender → ${this._shouldRender}`);
		this._shouldRender = true;
	}

	public onDidRender(): void {
		consoleObservableLogger.debug('>>> Entering onDidRender()');
		consoleObservableLogger.debug(`onDidRender(): this._shouldRender → ${this._shouldRender}`);
		this._shouldRender = false;
	}

	// --- begin event handlers

	public onCompositionStart(e: viewEvents.ViewCompositionStartEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCompositionStart(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onCompositionStart(e=${e})`);
		return false;
	}
	public onCompositionEnd(e: viewEvents.ViewCompositionEndEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCompositionEnd(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onCompositionEnd(e=${e})`);
		return false;
	}
	public onConfigurationChanged(e: viewEvents.ViewConfigurationChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onConfigurationChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onConfigurationChanged(e=${e})`);
		return false;
	}
	public onCursorStateChanged(e: viewEvents.ViewCursorStateChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onCursorStateChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onCursorStateChanged(e=${e})`);
		return false;
	}
	public onDecorationsChanged(e: viewEvents.ViewDecorationsChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onDecorationsChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onDecorationsChanged(e=${e})`);
		return false;
	}
	public onFlushed(e: viewEvents.ViewFlushedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFlushed(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFlushed(e=${e})`);
		return false;
	}
	public onFocusChanged(e: viewEvents.ViewFocusChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onFocusChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onFocusChanged(e=${e})`);
		return false;
	}
	public onLanguageConfigurationChanged(e: viewEvents.ViewLanguageConfigurationEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLanguageConfigurationChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLanguageConfigurationChanged(e=${e})`);
		return false;
	}
	public onLineMappingChanged(e: viewEvents.ViewLineMappingChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLineMappingChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLineMappingChanged(e=${e})`);
		return false;
	}
	public onLinesChanged(e: viewEvents.ViewLinesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesChanged(e=${e})`);
		return false;
	}
	public onLinesDeleted(e: viewEvents.ViewLinesDeletedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesDeleted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesDeleted(e=${e})`);
		return false;
	}
	public onLinesInserted(e: viewEvents.ViewLinesInsertedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onLinesInserted(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onLinesInserted(e=${e})`);
		return false;
	}
	public onRevealRangeRequest(e: viewEvents.ViewRevealRangeRequestEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onRevealRangeRequest(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onRevealRangeRequest(e=${e})`);
		return false;
	}
	public onScrollChanged(e: viewEvents.ViewScrollChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onScrollChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onScrollChanged(e=${e})`);
		return false;
	}
	public onThemeChanged(e: viewEvents.ViewThemeChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onThemeChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onThemeChanged(e=${e})`);
		return false;
	}
	public onTokensChanged(e: viewEvents.ViewTokensChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onTokensChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onTokensChanged(e=${e})`);
		return false;
	}
	public onTokensColorsChanged(e: viewEvents.ViewTokensColorsChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onTokensColorsChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onTokensColorsChanged(e=${e})`);
		return false;
	}
	public onZonesChanged(e: viewEvents.ViewZonesChangedEvent): boolean {
		consoleObservableLogger.debug(`>>> Entering onZonesChanged(e=${e})`);
		consoleObservableLogger.debug(`<<< Exiting onZonesChanged(e=${e})`);
		return false;
	}

	// --- end event handlers

	public handleEvents(events: viewEvents.ViewEvent[]): void {

		let shouldRender = false;

		for (let i = 0, len = events.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering handleEvents(events=${events})`);
			const e = events[i];

			switch (e.type) {

				case viewEvents.ViewEventType.ViewCompositionStart:
					if (this.onCompositionStart(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewCompositionEnd:
					if (this.onCompositionEnd(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewConfigurationChanged:
					if (this.onConfigurationChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewCursorStateChanged:
					if (this.onCursorStateChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewDecorationsChanged:
					if (this.onDecorationsChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewFlushed:
					if (this.onFlushed(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewFocusChanged:
					if (this.onFocusChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewLanguageConfigurationChanged:
					if (this.onLanguageConfigurationChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewLineMappingChanged:
					if (this.onLineMappingChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewLinesChanged:
					if (this.onLinesChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewLinesDeleted:
					if (this.onLinesDeleted(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewLinesInserted:
					if (this.onLinesInserted(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewRevealRangeRequest:
					if (this.onRevealRangeRequest(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewScrollChanged:
					if (this.onScrollChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewTokensChanged:
					if (this.onTokensChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewThemeChanged:
					if (this.onThemeChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewTokensColorsChanged:
					if (this.onTokensColorsChanged(e)) {
						shouldRender = true;
					}
					break;

				case viewEvents.ViewEventType.ViewZonesChanged:
					if (this.onZonesChanged(e)) {
						shouldRender = true;
					}
					break;

				default:
					console.info('View received unknown event: ');
					console.info(e);
			}
		}

		if (shouldRender) {
			this._shouldRender = true;
			consoleObservableLogger.debug(`handleEvents(events=${events}): this._shouldRender → ${this._shouldRender}`);
		}
	}
}
