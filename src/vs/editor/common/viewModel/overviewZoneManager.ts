consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const enum Constants {
	MINIMUM_HEIGHT = 4
}

export class ColorZone {
	_colorZoneBrand: void = undefined;

	public readonly from: number;
	public readonly to: number;
	public readonly colorId: number;

	constructor(from: number, to: number, colorId: number) {
		consoleObservableLogger.debug(`>>> Entering constructor(from=${from},to=${to},colorId=${colorId})`);
		this.from = from | 0;
		this.to = to | 0;
		this.colorId = colorId | 0;
	}

	public static compare(a: ColorZone, b: ColorZone): number {
		if (a.colorId === b.colorId) {
			consoleObservableLogger.debug(`>>> Entering compare(a=${a},b=${b})`);
			if (a.from === b.from) {
				return a.to - b.to;
			consoleObservableLogger.debug(`<<< Exiting compare(a=${a},b=${b})`);
			}
			return a.from - b.from;
		}
		return a.colorId - b.colorId;
	}
}

/**
 * A zone in the overview ruler
 */
export class OverviewRulerZone {
	_overviewRulerZoneBrand: void = undefined;

	public readonly startLineNumber: number;
	public readonly endLineNumber: number;
	/**
	 * If set to 0, the height in lines will be determined based on `endLineNumber`.
	 */
	public readonly heightInLines: number;
	public readonly color: string;

	private _colorZone: ColorZone | null;

	constructor(
		startLineNumber: number,
		endLineNumber: number,
		heightInLines: number,
		color: string
	) {
		this.startLineNumber = startLineNumber;
		this.endLineNumber = endLineNumber;
		this.heightInLines = heightInLines;
		this.color = color;
		this._colorZone = null;
		consoleObservableLogger.debug(`constructor(startLineNumber=${startLineNumber},endLineNumber=${endLineNumber},heightInLines=${heightInLines},color=${color}): this._colorZone → ${this._colorZone}`);
	}

	public static compare(a: OverviewRulerZone, b: OverviewRulerZone): number {
		if (a.color === b.color) {
			if (a.startLineNumber === b.startLineNumber) {
				if (a.heightInLines === b.heightInLines) {
					return a.endLineNumber - b.endLineNumber;
				}
				return a.heightInLines - b.heightInLines;
			}
			return a.startLineNumber - b.startLineNumber;
		}
		return a.color < b.color ? -1 : 1;
	}

	public setColorZone(colorZone: ColorZone): void {
		consoleObservableLogger.debug(`>>> Entering setColorZone(colorZone=${colorZone})`);
		consoleObservableLogger.debug(`setColorZone(colorZone=${colorZone}): this._colorZone → ${this._colorZone}`);
		this._colorZone = colorZone;
	}

	public getColorZones(): ColorZone | null {
		consoleObservableLogger.debug('>>> Entering getColorZones()');
		consoleObservableLogger.debug('<<< Exiting getColorZones()');
		return this._colorZone;
	}
}

export class OverviewZoneManager {

	private readonly _getVerticalOffsetForLine: (lineNumber: number) => number;
	private _zones: OverviewRulerZone[];
	private _colorZonesInvalid: boolean;
	private _lineHeight: number;
	private _domWidth: number;
	private _domHeight: number;
	private _outerHeight: number;
	private _pixelRatio: number;

	private _lastAssignedId: number;
	private readonly _color2Id: { [color: string]: number };
	private readonly _id2Color: string[];

	constructor(getVerticalOffsetForLine: (lineNumber: number) => number) {
		this._getVerticalOffsetForLine = getVerticalOffsetForLine;
		this._zones = [];
		consoleObservableLogger.debug(`constructor(getVerticalOffsetForLine=${getVerticalOffsetForLine}): this._getVerticalOffsetForLine → ${this._getVerticalOffsetForLine}`);
		this._colorZonesInvalid = false;
		this._lineHeight = 0;
		consoleObservableLogger.debug(`constructor(getVerticalOffsetForLine=${getVerticalOffsetForLine}): this._zones → ${this._zones}`);
		this._domWidth = 0;
		this._domHeight = 0;
		consoleObservableLogger.debug(`constructor(getVerticalOffsetForLine=${getVerticalOffsetForLine}): this._colorZonesInvalid → ${this._colorZonesInvalid}`);
		this._outerHeight = 0;
		this._pixelRatio = 1;
		consoleObservableLogger.debug(`constructor(getVerticalOffsetForLine=${getVerticalOffsetForLine}): this._lineHeight → ${this._lineHeight}`);

		this._lastAssignedId = 0;
		consoleObservableLogger.debug(`constructor(getVerticalOffsetForLine=${getVerticalOffsetForLine}): this._domWidth → ${this._domWidth}`);
		this._color2Id = Object.create(null);
		this._id2Color = [];
	}

	public getId2Color(): string[] {
		consoleObservableLogger.debug('>>> Entering getId2Color()');
		consoleObservableLogger.debug('<<< Exiting getId2Color()');
		return this._id2Color;
	}

	public setZones(newZones: OverviewRulerZone[]): void {
		consoleObservableLogger.debug(`>>> Entering setZones(newZones=${newZones})`);
		this._zones = newZones;
		this._zones.sort(OverviewRulerZone.compare);
		consoleObservableLogger.debug(`<<< Exiting setZones(newZones=${newZones})`);
	}

	public setLineHeight(lineHeight: number): boolean {
		if (this._lineHeight === lineHeight) {
			consoleObservableLogger.debug(`>>> Entering setLineHeight(lineHeight=${lineHeight})`);
			return false;
		}
		this._lineHeight = lineHeight;
		this._colorZonesInvalid = true;
		consoleObservableLogger.debug(`setLineHeight(lineHeight=${lineHeight}): this._lineHeight → ${this._lineHeight}`);
		return true;
	}

	public setPixelRatio(pixelRatio: number): void {
		consoleObservableLogger.debug(`>>> Entering setPixelRatio(pixelRatio=${pixelRatio})`);
		this._pixelRatio = pixelRatio;
		this._colorZonesInvalid = true;
		consoleObservableLogger.debug(`setPixelRatio(pixelRatio=${pixelRatio}): this._pixelRatio → ${this._pixelRatio}`);
	}

	public getDOMWidth(): number {
		consoleObservableLogger.debug('>>> Entering getDOMWidth()');
		consoleObservableLogger.debug('<<< Exiting getDOMWidth()');
		return this._domWidth;
	}

	public getCanvasWidth(): number {
		consoleObservableLogger.debug('>>> Entering getCanvasWidth()');
		consoleObservableLogger.debug('<<< Exiting getCanvasWidth()');
		return this._domWidth * this._pixelRatio;
	}

	public setDOMWidth(width: number): boolean {
		if (this._domWidth === width) {
			consoleObservableLogger.debug(`>>> Entering setDOMWidth(width=${width})`);
			return false;
		}
		this._domWidth = width;
		this._colorZonesInvalid = true;
		consoleObservableLogger.debug(`setDOMWidth(width=${width}): this._domWidth → ${this._domWidth}`);
		return true;
	}

	public getDOMHeight(): number {
		consoleObservableLogger.debug('>>> Entering getDOMHeight()');
		consoleObservableLogger.debug('<<< Exiting getDOMHeight()');
		return this._domHeight;
	}

	public getCanvasHeight(): number {
		consoleObservableLogger.debug('>>> Entering getCanvasHeight()');
		consoleObservableLogger.debug('<<< Exiting getCanvasHeight()');
		return this._domHeight * this._pixelRatio;
	}

	public setDOMHeight(height: number): boolean {
		if (this._domHeight === height) {
			consoleObservableLogger.debug(`>>> Entering setDOMHeight(height=${height})`);
			return false;
		}
		this._domHeight = height;
		this._colorZonesInvalid = true;
		consoleObservableLogger.debug(`setDOMHeight(height=${height}): this._domHeight → ${this._domHeight}`);
		return true;
	}

	public getOuterHeight(): number {
		consoleObservableLogger.debug('>>> Entering getOuterHeight()');
		consoleObservableLogger.debug('<<< Exiting getOuterHeight()');
		return this._outerHeight;
	}

	public setOuterHeight(outerHeight: number): boolean {
		if (this._outerHeight === outerHeight) {
			consoleObservableLogger.debug(`>>> Entering setOuterHeight(outerHeight=${outerHeight})`);
			return false;
		}
		this._outerHeight = outerHeight;
		this._colorZonesInvalid = true;
		consoleObservableLogger.debug(`setOuterHeight(outerHeight=${outerHeight}): this._outerHeight → ${this._outerHeight}`);
		return true;
	}

	public resolveColorZones(): ColorZone[] {
		const colorZonesInvalid = this._colorZonesInvalid;
		const lineHeight = Math.floor(this._lineHeight);
		consoleObservableLogger.debug(`resolveColorZones(): lineHeight → ${lineHeight}`);
		const totalHeight = Math.floor(this.getCanvasHeight());
		consoleObservableLogger.debug(`resolveColorZones(): totalHeight → ${totalHeight}`);
		const outerHeight = Math.floor(this._outerHeight);
		consoleObservableLogger.debug(`resolveColorZones(): outerHeight → ${outerHeight}`);
		const heightRatio = totalHeight / outerHeight;
		const halfMinimumHeight = Math.floor(Constants.MINIMUM_HEIGHT * this._pixelRatio / 2);
		consoleObservableLogger.debug(`resolveColorZones(): halfMinimumHeight → ${halfMinimumHeight}`);

		const allColorZones: ColorZone[] = [];
		for (let i = 0, len = this._zones.length; i < len; i++) {
			consoleObservableLogger.debug('>>> Entering resolveColorZones()');
			const zone = this._zones[i];

			consoleObservableLogger.debug(`resolveColorZones(): zone → ${zone}`);
			if (!colorZonesInvalid) {
				const colorZone = zone.getColorZones();
				if (colorZone) {
					allColorZones.push(colorZone);
					continue;
				}
			}

			const offset1 = this._getVerticalOffsetForLine(zone.startLineNumber);
			const offset2 = (
				zone.heightInLines === 0
					? this._getVerticalOffsetForLine(zone.endLineNumber) + lineHeight
					: offset1 + zone.heightInLines * lineHeight
			);

			consoleObservableLogger.debug(`resolveColorZones(): offset1 → ${offset1}`);
			const y1 = Math.floor(heightRatio * offset1);
			consoleObservableLogger.debug(`resolveColorZones(): y1 → ${y1}`);
			const y2 = Math.floor(heightRatio * offset2);
			consoleObservableLogger.debug(`resolveColorZones(): y2 → ${y2}`);

			let ycenter = Math.floor((y1 + y2) / 2);
			consoleObservableLogger.debug(`resolveColorZones(): ycenter → ${ycenter}`);
			let halfHeight = (y2 - ycenter);
			consoleObservableLogger.debug(`resolveColorZones(): halfHeight → ${halfHeight}`);

			if (halfHeight < halfMinimumHeight) {
				halfHeight = halfMinimumHeight;
			}

			if (ycenter - halfHeight < 0) {
				ycenter = halfHeight;
			}
			if (ycenter + halfHeight > totalHeight) {
				ycenter = totalHeight - halfHeight;
			}

			const color = zone.color;
			let colorId = this._color2Id[color];
			consoleObservableLogger.debug(`resolveColorZones(): colorId → ${colorId}`);
			if (!colorId) {
				colorId = (++this._lastAssignedId);
				this._color2Id[color] = colorId;
				this._id2Color[colorId] = color;
			}
			const colorZone = new ColorZone(ycenter - halfHeight, ycenter + halfHeight, colorId);
			consoleObservableLogger.debug(`resolveColorZones(): colorZone → ${colorZone}`);

			zone.setColorZone(colorZone);
			consoleObservableLogger.debug('<<< Exiting resolveColorZones()');
			allColorZones.push(colorZone);
		}

		this._colorZonesInvalid = false;

		consoleObservableLogger.debug(`resolveColorZones(): this._colorZonesInvalid → ${this._colorZonesInvalid}`);
		allColorZones.sort(ColorZone.compare);
		return allColorZones;
	}
}
