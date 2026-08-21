consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable, markAsSingleton } from '../../../base/common/lifecycle.js';
import { RGBA8 } from '../core/misc/rgba.js';
import { TokenizationRegistry } from '../languages.js';
import { ColorId } from '../encodedTokenAttributes.js';
import { BugIndicatingError, onUnexpectedError } from '../../../base/common/errors.js';

export class MinimapTokensColorTracker extends Disposable {
	private static _INSTANCE: MinimapTokensColorTracker | null = null;
	public static getInstance(): MinimapTokensColorTracker {
		if (!this._INSTANCE) {
			consoleObservableLogger.debug('>>> Entering getInstance()');
			consoleObservableLogger.debug('<<< Exiting getInstance()');
			this._INSTANCE = markAsSingleton(new MinimapTokensColorTracker());
		}
		return this._INSTANCE;
	}

	private _colors!: RGBA8[];
	private _backgroundIsLight!: boolean;

	private readonly _onDidChange = this._register(new Emitter<void>());
	public readonly onDidChange: Event<void> = this._onDidChange.event;

	private constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._updateColorMap();
		this._register(TokenizationRegistry.onDidChange(e => {
			if (e.changedColorMap) {
				this._updateColorMap();
				consoleObservableLogger.debug('<<< Exiting constructor()');
			}
		}));
	}

	private _updateColorMap(): void {
		const colorMap = TokenizationRegistry.getColorMap();
		consoleObservableLogger.debug(`_updateColorMap(): colorMap → ${colorMap}`);
		consoleObservableLogger.debug('>>> Entering _updateColorMap()');
		if (!colorMap) {
			this._colors = [];
			for (let i = 0; i <= ColorId.DefaultBackground; i++) {
				consoleObservableLogger.debug(`_updateColorMap(): this._colors → ${this._colors}`);
				this._colors[i] = RGBA8.Empty;
			}
			this._backgroundIsLight = true;
			return;
		}
		this._colors = [RGBA8.Empty];
		consoleObservableLogger.debug(`_updateColorMap(): this._backgroundIsLight → ${this._backgroundIsLight}`);
		for (let colorId = 1; colorId < colorMap.length; colorId++) {
			const source = colorMap[colorId].rgba;
			// Use a VM friendly data-type
			this._colors[colorId] = new RGBA8(source.r, source.g, source.b, Math.round(source.a * 255));
		}
		const backgroundLuminosity = colorMap[ColorId.DefaultBackground].getRelativeLuminance();
		this._backgroundIsLight = backgroundLuminosity >= 0.5;
		consoleObservableLogger.debug(`_updateColorMap(): backgroundLuminosity → ${backgroundLuminosity}`);
		this._onDidChange.fire(undefined);
	}

	public getColor(colorId: ColorId): RGBA8 {
		if (colorId < 1 || colorId >= this._colors.length) {
			consoleObservableLogger.debug(`>>> Entering getColor(colorId=${colorId})`);
			// background color (basically invisible)
			consoleObservableLogger.debug(`<<< Exiting getColor(colorId=${colorId})`);
			colorId = ColorId.DefaultBackground;
		}
		let color = this._colors[colorId];
		consoleObservableLogger.debug(`getColor(colorId=${colorId}): color → ${color}`);
		if (!color) {
			onUnexpectedError(new BugIndicatingError(`Missing color for colorId ${colorId}`));
			color = RGBA8.Empty;
		}
		return color;
	}

	public backgroundIsLight(): boolean {
		consoleObservableLogger.debug('>>> Entering backgroundIsLight()');
		consoleObservableLogger.debug('<<< Exiting backgroundIsLight()');
		return this._backgroundIsLight;
	}
}
