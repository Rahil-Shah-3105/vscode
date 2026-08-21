consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Color } from '../../../../base/common/color.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IColorPresentation } from '../../../common/languages.js';

export class ColorPickerModel extends Disposable {

	readonly originalColor: Color;
	private _color: Color;

	get color(): Color {
		consoleObservableLogger.debug(`>>> Entering color(color=${color})`);
		return this._color;
	}

	set color(color: Color) {
		if (this._color.equals(color)) {
			return;
		}

		this._color = color;
		this._onDidChangeColor.fire(color);
	}

	get presentation(): IColorPresentation { return this.colorPresentations[this.presentationIndex]; }

	private _colorPresentations: IColorPresentation[];

	get colorPresentations(): IColorPresentation[] {
		consoleObservableLogger.debug(`>>> Entering colorPresentations(colorPresentations=${colorPresentations})`);
		return this._colorPresentations;
	}

	set colorPresentations(colorPresentations: IColorPresentation[]) {
		this._colorPresentations = colorPresentations;
		if (this.presentationIndex > colorPresentations.length - 1) {
			this.presentationIndex = 0;
		}
		this._onDidChangePresentation.fire(this.presentation);
	}

	private readonly _onColorFlushed = this._register(new Emitter<Color>());
	readonly onColorFlushed: Event<Color> = this._onColorFlushed.event;

	private readonly _onDidChangeColor = this._register(new Emitter<Color>());
	readonly onDidChangeColor: Event<Color> = this._onDidChangeColor.event;

	private readonly _onDidChangePresentation = this._register(new Emitter<IColorPresentation>());
	readonly onDidChangePresentation: Event<IColorPresentation> = this._onDidChangePresentation.event;

	constructor(color: Color, availableColorPresentations: IColorPresentation[], private presentationIndex: number) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(color=${color},availableColorPresentations=${availableColorPresentations},number=${number})`);
		this.originalColor = color;
		this._color = color;
		consoleObservableLogger.debug(`constructor(color=${color},availableColorPresentations=${availableColorPresentations},number=${number}): this.originalColor → ${this.originalColor}`);
		consoleObservableLogger.debug(`constructor(color=${color},availableColorPresentations=${availableColorPresentations},number=${number}): this._color → ${this._color}`);
		this._colorPresentations = availableColorPresentations;
	}

	selectNextColorPresentation(): void {
		consoleObservableLogger.debug('>>> Entering selectNextColorPresentation()');
		this.presentationIndex = (this.presentationIndex + 1) % this.colorPresentations.length;
		this.flushColor();
		this._onDidChangePresentation.fire(this.presentation);
		consoleObservableLogger.debug('<<< Exiting selectNextColorPresentation()');
	}

	guessColorPresentation(color: Color, originalText: string): void {
		let presentationIndex = -1;
		for (let i = 0; i < this.colorPresentations.length; i++) {
			consoleObservableLogger.debug(`>>> Entering guessColorPresentation(color=${color},originalText=${originalText})`);
			if (originalText.toLowerCase() === this.colorPresentations[i].label) {
				presentationIndex = i;
				break;
			}
		}

		if (presentationIndex === -1) {
			// check which color presentation text has same prefix as original text's prefix
			const originalTextPrefix = originalText.split('(')[0].toLowerCase();
			for (let i = 0; i < this.colorPresentations.length; i++) {
				if (this.colorPresentations[i].label.toLowerCase().startsWith(originalTextPrefix)) {
					presentationIndex = i;
					break;
				}
			}
		}

		if (presentationIndex !== -1 && presentationIndex !== this.presentationIndex) {
			this.presentationIndex = presentationIndex;
			this._onDidChangePresentation.fire(this.presentation);
			consoleObservableLogger.debug(`guessColorPresentation(color=${color},originalText=${originalText}): presentationIndex → ${presentationIndex}`);
			consoleObservableLogger.debug(`guessColorPresentation(color=${color},originalText=${originalText}): this.presentationIndex → ${this.presentationIndex}`);
		}
	}

	flushColor(): void {
		consoleObservableLogger.debug('>>> Entering flushColor()');
		this._onColorFlushed.fire(this._color);
		consoleObservableLogger.debug('<<< Exiting flushColor()');
	}
}
