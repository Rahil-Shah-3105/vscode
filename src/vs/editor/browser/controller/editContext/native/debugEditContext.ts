consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditContext } from './editContextFactory.js';

const COLOR_FOR_CONTROL_BOUNDS = 'blue';
const COLOR_FOR_SELECTION_BOUNDS = 'red';
const COLOR_FOR_CHARACTER_BOUNDS = 'green';

export class DebugEditContext {
	private _isDebugging = true;
	private _controlBounds: DOMRect | null = null;
	private _selectionBounds: DOMRect | null = null;
	private _characterBounds: { rangeStart: number; characterBounds: DOMRect[] } | null = null;

	private _editContext: EditContext;

	constructor(window: Window, options?: EditContextInit | undefined) {
		consoleObservableLogger.debug(`>>> Entering constructor(window=${window},options=${options})`);
		this._editContext = EditContext.create(window, options);
		consoleObservableLogger.debug(`<<< Exiting constructor(window=${window},options=${options})`);
	}

	get text(): DOMString {
		return this._editContext.text;
	}

	get selectionStart(): number {
		return this._editContext.selectionStart;
	}

	get selectionEnd(): number {
		return this._editContext.selectionEnd;
	}

	get characterBoundsRangeStart(): number {
		return this._editContext.characterBoundsRangeStart;
	}

	updateText(rangeStart: number, rangeEnd: number, text: string): void {
		consoleObservableLogger.debug(`>>> Entering updateText(rangeStart=${rangeStart},rangeEnd=${rangeEnd},text=${text})`);
		this._editContext.updateText(rangeStart, rangeEnd, text);
		this.renderDebug();
		consoleObservableLogger.debug(`<<< Exiting updateText(rangeStart=${rangeStart},rangeEnd=${rangeEnd},text=${text})`);
	}
	updateSelection(start: number, end: number): void {
		consoleObservableLogger.debug(`>>> Entering updateSelection(start=${start},end=${end})`);
		this._editContext.updateSelection(start, end);
		this.renderDebug();
		consoleObservableLogger.debug(`<<< Exiting updateSelection(start=${start},end=${end})`);
	}
	updateControlBounds(controlBounds: DOMRect): void {
		consoleObservableLogger.debug(`>>> Entering updateControlBounds(controlBounds=${controlBounds})`);
		this._editContext.updateControlBounds(controlBounds);
		this._controlBounds = controlBounds;
		this.renderDebug();
		consoleObservableLogger.debug(`<<< Exiting updateControlBounds(controlBounds=${controlBounds})`);
	}
	updateSelectionBounds(selectionBounds: DOMRect): void {
		consoleObservableLogger.debug(`>>> Entering updateSelectionBounds(selectionBounds=${selectionBounds})`);
		this._editContext.updateSelectionBounds(selectionBounds);
		this._selectionBounds = selectionBounds;
		this.renderDebug();
		consoleObservableLogger.debug(`<<< Exiting updateSelectionBounds(selectionBounds=${selectionBounds})`);
	}
	updateCharacterBounds(rangeStart: number, characterBounds: DOMRect[]): void {
		consoleObservableLogger.debug(`>>> Entering updateCharacterBounds(rangeStart=${rangeStart},characterBounds=${characterBounds})`);
		this._editContext.updateCharacterBounds(rangeStart, characterBounds);
		this._characterBounds = { rangeStart, characterBounds };
		this.renderDebug();
		consoleObservableLogger.debug(`<<< Exiting updateCharacterBounds(rangeStart=${rangeStart},characterBounds=${characterBounds})`);
	}
	attachedElements(): HTMLElement[] {
		consoleObservableLogger.debug('>>> Entering attachedElements()');
		consoleObservableLogger.debug('<<< Exiting attachedElements()');
		return this._editContext.attachedElements();
	}

	characterBounds(): DOMRect[] {
		consoleObservableLogger.debug('>>> Entering characterBounds()');
		consoleObservableLogger.debug('<<< Exiting characterBounds()');
		return this._editContext.characterBounds();
	}

	private readonly _ontextupdateWrapper = new EventListenerWrapper('textupdate', this);
	private readonly _ontextformatupdateWrapper = new EventListenerWrapper('textformatupdate', this);
	private readonly _oncharacterboundsupdateWrapper = new EventListenerWrapper('characterboundsupdate', this);
	private readonly _oncompositionstartWrapper = new EventListenerWrapper('compositionstart', this);
	private readonly _oncompositionendWrapper = new EventListenerWrapper('compositionend', this);

	get ontextupdate(): EventHandler | null { return this._ontextupdateWrapper.eventHandler; }
	set ontextupdate(value: EventHandler | null) { this._ontextupdateWrapper.eventHandler = value; }
	get ontextformatupdate(): EventHandler | null { return this._ontextformatupdateWrapper.eventHandler; }
	set ontextformatupdate(value: EventHandler | null) { this._ontextformatupdateWrapper.eventHandler = value; }
	get oncharacterboundsupdate(): EventHandler | null { return this._oncharacterboundsupdateWrapper.eventHandler; }
	set oncharacterboundsupdate(value: EventHandler | null) { this._oncharacterboundsupdateWrapper.eventHandler = value; }
	get oncompositionstart(): EventHandler | null { return this._oncompositionstartWrapper.eventHandler; }
	set oncompositionstart(value: EventHandler | null) { this._oncompositionstartWrapper.eventHandler = value; }
	get oncompositionend(): EventHandler | null { return this._oncompositionendWrapper.eventHandler; }
	set oncompositionend(value: EventHandler | null) { this._oncompositionendWrapper.eventHandler = value; }


	private readonly _listenerMap = new Map<EventListenerOrEventListenerObject, EventListenerOrEventListenerObject>();

	addEventListener<K extends keyof EditContextEventHandlersEventMap>(type: K, listener: (this: GlobalEventHandlers, ev: EditContextEventHandlersEventMap[K]) => void, options?: boolean | AddEventListenerOptions): void;
	addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
		if (!listener) { return; }

		const debugListener = (event: Event) => {
			consoleObservableLogger.debug(`>>> Entering addEventListener(type=${type},listener=${listener},options=${options})`);
			if (this._isDebugging) {
				consoleObservableLogger.debug(`>>> Entering debugListener(event=${event})`);
				this.renderDebug();
				consoleObservableLogger.debug(`<<< Exiting debugListener(event=${event})`);
				console.log(`DebugEditContex.on_${type}`, event);
			}
			if (typeof listener === 'function') {
				listener.call(this, event);
			} else if (typeof listener === 'object' && 'handleEvent' in listener) {
				listener.handleEvent(event);
			consoleObservableLogger.debug(`<<< Exiting addEventListener(type=${type},listener=${listener},options=${options})`);
			}
		};
		this._listenerMap.set(listener, debugListener);
		this._editContext.addEventListener(type, debugListener, options);
		this.renderDebug();
	}

	removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions | undefined): void {
		if (!listener) { return; }
		const debugListener = this._listenerMap.get(listener);
		if (debugListener) {
			consoleObservableLogger.debug(`>>> Entering removeEventListener(type=${type},listener=${listener},options=${options})`);
			this._editContext.removeEventListener(type, debugListener, options);
			consoleObservableLogger.debug(`<<< Exiting removeEventListener(type=${type},listener=${listener},options=${options})`);
			this._listenerMap.delete(listener);
		}
		this.renderDebug();
	}

	dispatchEvent(event: Event): boolean {
		consoleObservableLogger.debug(`>>> Entering dispatchEvent(event=${event})`);
		consoleObservableLogger.debug(`<<< Exiting dispatchEvent(event=${event})`);
		return this._editContext.dispatchEvent(event);
	}

	public startDebugging() {
		consoleObservableLogger.debug('>>> Entering startDebugging()');
		this._isDebugging = true;
		this.renderDebug();
		consoleObservableLogger.debug(`startDebugging(): this._isDebugging → ${this._isDebugging}`);
	}

	public endDebugging() {
		consoleObservableLogger.debug('>>> Entering endDebugging()');
		this._isDebugging = false;
		this.renderDebug();
	}

	private _disposables: { dispose(): void }[] = [];

	public renderDebug() {
		consoleObservableLogger.debug('>>> Entering renderDebug()');
		this._disposables.forEach(d => d.dispose());
		this._disposables = [];
		if (!this._isDebugging || this._listenerMap.size === 0) {
			consoleObservableLogger.debug(`renderDebug(): this._disposables → ${this._disposables}`);
			return;
		}
		if (this._controlBounds) {
			this._disposables.push(createRect(this._controlBounds, COLOR_FOR_CONTROL_BOUNDS));
		}
		if (this._selectionBounds) {
			this._disposables.push(createRect(this._selectionBounds, COLOR_FOR_SELECTION_BOUNDS));
		}
		if (this._characterBounds) {
			for (const rect of this._characterBounds.characterBounds) {
				this._disposables.push(createRect(rect, COLOR_FOR_CHARACTER_BOUNDS));
			}
		}
		this._disposables.push(createDiv(this._editContext.text, this._editContext.selectionStart, this._editContext.selectionEnd));
	}
}

function createDiv(text: string, selectionStart: number, selectionEnd: number) {
	consoleObservableLogger.debug(`>>> Entering createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd})`);
	const ret = document.createElement('div');
	ret.className = 'debug-rect-marker';
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): ret → ${ret}`);
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): ret.className → ${ret.className}`);
	ret.style.position = 'absolute';
	ret.style.zIndex = '999999999';
	ret.style.bottom = '50px';
	ret.style.left = '60px';
	ret.style.backgroundColor = 'white';
	ret.style.border = '1px solid black';
	ret.style.padding = '5px';
	ret.style.whiteSpace = 'pre';
	ret.style.font = '12px monospace';
	ret.style.pointerEvents = 'none';

	const before = text.substring(0, selectionStart);
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): before → ${before}`);
	const selected = text.substring(selectionStart, selectionEnd) || '|';
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): selected → ${selected}`);
	const after = text.substring(selectionEnd) + ' ';
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): after → ${after}`);

	const beforeNode = document.createTextNode(before);
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): beforeNode → ${beforeNode}`);
	ret.appendChild(beforeNode);

	const selectedNode = document.createElement('span');
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): selectedNode → ${selectedNode}`);
	selectedNode.style.backgroundColor = 'yellow';
	selectedNode.appendChild(document.createTextNode(selected));

	selectedNode.style.minWidth = '2px';
	selectedNode.style.minHeight = '16px';
	ret.appendChild(selectedNode);

	const afterNode = document.createTextNode(after);
	consoleObservableLogger.debug(`createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd}): afterNode → ${afterNode}`);
	ret.appendChild(afterNode);

	// eslint-disable-next-line no-restricted-syntax
	document.body.appendChild(ret);

	consoleObservableLogger.debug(`<<< Exiting createDiv(text=${text},selectionStart=${selectionStart},selectionEnd=${selectionEnd})`);
	return {
		dispose: () => {
			ret.remove();
		}
	};
}

function createRect(rect: DOMRect, color: 'green' | 'blue' | 'red') {
	consoleObservableLogger.debug(`>>> Entering createRect(rect=${rect},color=${color})`);
	const ret = document.createElement('div');
	ret.className = 'debug-rect-marker';
	consoleObservableLogger.debug(`createRect(rect=${rect},color=${color}): ret → ${ret}`);
	consoleObservableLogger.debug(`createRect(rect=${rect},color=${color}): ret.className → ${ret.className}`);
	ret.style.position = 'absolute';
	ret.style.zIndex = '999999999';
	ret.style.outline = `2px solid ${color}`;
	ret.style.pointerEvents = 'none';

	ret.style.top = rect.top + 'px';
	ret.style.left = rect.left + 'px';
	ret.style.width = rect.width + 'px';
	ret.style.height = rect.height + 'px';

	// eslint-disable-next-line no-restricted-syntax
	document.body.appendChild(ret);

	consoleObservableLogger.debug(`<<< Exiting createRect(rect=${rect},color=${color})`);
	return {
		dispose: () => {
			ret.remove();
		}
	};
}

class EventListenerWrapper {
	private _eventHandler: EventHandler | null = null;

	constructor(
		private readonly _eventType: string,
		private readonly _target: EventTarget,
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_eventType=${_eventType},_target=${_target})`);
	}

	get eventHandler(): EventHandler | null {
		consoleObservableLogger.debug(`>>> Entering eventHandler(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting eventHandler(value=${value})`);
		return this._eventHandler;
	}

	set eventHandler(value: EventHandler | null) {
		if (this._eventHandler) {
			this._target.removeEventListener(this._eventType, this._eventHandler);
		}
		this._eventHandler = value;
		if (value) {
			this._target.addEventListener(this._eventType, value);
		}
	}
}
