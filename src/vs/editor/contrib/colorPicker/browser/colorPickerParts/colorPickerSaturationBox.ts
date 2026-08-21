/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import '../colorPicker.css';
import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { GlobalPointerMoveMonitor } from '../../../../../base/browser/globalPointerMoveMonitor.js';
import { Color, HSVA } from '../../../../../base/common/color.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ColorPickerModel } from '../colorPickerModel.js';

const $ = dom.$;

export class SaturationBox extends Disposable {

	private readonly _domNode: HTMLElement;
	private readonly selection: HTMLElement;
	private readonly _canvas: HTMLCanvasElement;
	private width!: number;
	private height!: number;

	private monitor: GlobalPointerMoveMonitor | null;
	private readonly _onDidChange = this._register(new Emitter<{ s: number; v: number }>());
	readonly onDidChange: Event<{ s: number; v: number }> = this._onDidChange.event;

	private readonly _onColorFlushed = this._register(new Emitter<void>());
	readonly onColorFlushed: Event<void> = this._onColorFlushed.event;

	constructor(container: HTMLElement, private readonly model: ColorPickerModel, private pixelRatio: number) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},ColorPickerModel=${ColorPickerModel},number=${number})`);

		this._domNode = $('.saturation-wrap');
		dom.append(container, this._domNode);

		// Create canvas, draw selected color
		this._canvas = document.createElement('canvas');
		this._canvas.className = 'saturation-box';
		dom.append(this._domNode, this._canvas);

		// Add selection circle
		this.selection = $('.saturation-selection');
		dom.append(this._domNode, this.selection);

		this.layout();

		this._register(dom.addDisposableListener(this._domNode, dom.EventType.POINTER_DOWN, e => this.onPointerDown(e)));
		this._register(this.model.onDidChangeColor(this.onDidChangeColor, this));
		this.monitor = null;
		consoleObservableLogger.debug(`constructor(container=${container},ColorPickerModel=${ColorPickerModel},number=${number}): this.monitor → ${this.monitor}`);
	}

	public get domNode() {
		consoleObservableLogger.debug('>>> Entering domNode()');
		consoleObservableLogger.debug('<<< Exiting domNode()');
		return this._domNode;
	}

	private onPointerDown(e: PointerEvent): void {
		if (!e.target || !(e.target instanceof Element)) {
			consoleObservableLogger.debug(`>>> Entering onPointerDown(e=${e})`);
			return;
		}
		this.monitor = this._register(new GlobalPointerMoveMonitor());
		const origin = dom.getDomNodePagePosition(this._domNode);
		consoleObservableLogger.debug(`onPointerDown(e=${e}): origin → ${origin}`);

		if (e.target !== this.selection) {
			this.onDidChangePosition(e.offsetX, e.offsetY);
		}

		this.monitor.startMonitoring(e.target, e.pointerId, e.buttons, event => this.onDidChangePosition(event.pageX - origin.left, event.pageY - origin.top), () => null);

		const pointerUpListener = dom.addDisposableListener(e.target.ownerDocument, dom.EventType.POINTER_UP, () => {
			this._onColorFlushed.fire();
			pointerUpListener.dispose();
			if (this.monitor) {
				this.monitor.stopMonitoring(true);
				this.monitor = null;
			}
		}, true);
	}

	private onDidChangePosition(left: number, top: number): void {
		consoleObservableLogger.debug(`>>> Entering onDidChangePosition(left=${left},top=${top})`);
		const s = Math.max(0, Math.min(1, left / this.width));
		consoleObservableLogger.debug(`onDidChangePosition(left=${left},top=${top}): s → ${s}`);
		const v = Math.max(0, Math.min(1, 1 - (top / this.height)));
		consoleObservableLogger.debug(`onDidChangePosition(left=${left},top=${top}): v → ${v}`);

		this.paintSelection(s, v);
		this._onDidChange.fire({ s, v });
		consoleObservableLogger.debug(`<<< Exiting onDidChangePosition(left=${left},top=${top})`);
	}

	layout(): void {
		consoleObservableLogger.debug('>>> Entering layout()');
		this.width = this._domNode.offsetWidth;
		this.height = this._domNode.offsetHeight;
		this._canvas.width = this.width * this.pixelRatio;
		consoleObservableLogger.debug(`layout(): this.width → ${this.width}`);
		this._canvas.height = this.height * this.pixelRatio;
		this.paint();
		consoleObservableLogger.debug(`layout(): this.height → ${this.height}`);

		const hsva = this.model.color.hsva;
		this.paintSelection(hsva.s, hsva.v);
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	private paint(): void {
		consoleObservableLogger.debug('>>> Entering paint()');
		const hsva = this.model.color.hsva;
		const saturatedColor = new Color(new HSVA(hsva.h, 1, 1, 1));
		consoleObservableLogger.debug(`paint(): saturatedColor → ${saturatedColor}`);
		const ctx = this._canvas.getContext('2d')!;
		consoleObservableLogger.debug(`paint(): ctx → ${ctx}`);

		const whiteGradient = ctx.createLinearGradient(0, 0, this._canvas.width, 0);
		consoleObservableLogger.debug(`paint(): whiteGradient → ${whiteGradient}`);
		whiteGradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
		whiteGradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.5)');
		whiteGradient.addColorStop(1, 'rgba(255, 255, 255, 0)');

		const blackGradient = ctx.createLinearGradient(0, 0, 0, this._canvas.height);
		consoleObservableLogger.debug(`paint(): blackGradient → ${blackGradient}`);
		blackGradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
		blackGradient.addColorStop(1, 'rgba(0, 0, 0, 1)');

		ctx.rect(0, 0, this._canvas.width, this._canvas.height);
		ctx.fillStyle = Color.Format.CSS.format(saturatedColor)!;
		ctx.fill();
		ctx.fillStyle = whiteGradient;
		consoleObservableLogger.debug(`paint(): ctx.fillStyle → ${ctx.fillStyle}`);
		ctx.fill();
		ctx.fillStyle = blackGradient;
		ctx.fill();
		consoleObservableLogger.debug('<<< Exiting paint()');
	}

	private paintSelection(s: number, v: number): void {
		consoleObservableLogger.debug(`>>> Entering paintSelection(s=${s},v=${v})`);
		this.selection.style.left = `${s * this.width}px`;
		this.selection.style.top = `${this.height - v * this.height}px`;
		consoleObservableLogger.debug(`<<< Exiting paintSelection(s=${s},v=${v})`);
	}

	private onDidChangeColor(color: Color): void {
		if (this.monitor && this.monitor.isMonitoring()) {
			consoleObservableLogger.debug(`>>> Entering onDidChangeColor(color=${color})`);
			consoleObservableLogger.debug(`<<< Exiting onDidChangeColor(color=${color})`);
			return;
		}
		this.paint();
		const hsva = color.hsva;
		this.paintSelection(hsva.s, hsva.v);
	}
}
