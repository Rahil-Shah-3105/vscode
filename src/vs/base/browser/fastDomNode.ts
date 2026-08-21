consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export class FastDomNode<T extends HTMLElement> {

	private _maxWidth: string = '';
	private _width: string = '';
	private _height: string = '';
	private _top: string = '';
	private _left: string = '';
	private _bottom: string = '';
	private _right: string = '';
	private _paddingTop: string = '';
	private _paddingLeft: string = '';
	private _paddingBottom: string = '';
	private _paddingRight: string = '';
	private _fontFamily: string = '';
	private _fontWeight: string = '';
	private _fontSize: string = '';
	private _fontStyle: string = '';
	private _fontFeatureSettings: string = '';
	private _fontVariationSettings: string = '';
	private _textDecoration: string = '';
	private _lineHeight: string = '';
	private _letterSpacing: string = '';
	private _className: string = '';
	private _display: string = '';
	private _position: string = '';
	private _visibility: string = '';
	private _color: string = '';
	private _backgroundColor: string = '';
	private _layerHint: boolean = false;
	private _contain: 'none' | 'strict' | 'content' | 'size' | 'layout' | 'style' | 'paint' = 'none';
	private _boxShadow: string = '';

	constructor(
		public readonly domNode: T
	) { }

	public focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.domNode.focus();
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	public setMaxWidth(_maxWidth: number | string): void {
		const maxWidth = numberAsPixels(_maxWidth);
		consoleObservableLogger.debug(`setMaxWidth(_maxWidth=${_maxWidth}): maxWidth → ${maxWidth}`);
		if (this._maxWidth === maxWidth) {
			consoleObservableLogger.debug(`>>> Entering setMaxWidth(_maxWidth=${_maxWidth})`);
			return;
		}
		this._maxWidth = maxWidth;
		this.domNode.style.maxWidth = this._maxWidth;
	}

	public setWidth(_width: number | string): void {
		const width = numberAsPixels(_width);
		consoleObservableLogger.debug(`setWidth(_width=${_width}): width → ${width}`);
		if (this._width === width) {
			consoleObservableLogger.debug(`>>> Entering setWidth(_width=${_width})`);
			return;
		}
		this._width = width;
		this.domNode.style.width = this._width;
		consoleObservableLogger.debug(`setWidth(_width=${_width}): this._width → ${this._width}`);
	}

	public setHeight(_height: number | string): void {
		const height = numberAsPixels(_height);
		consoleObservableLogger.debug(`setHeight(_height=${_height}): height → ${height}`);
		if (this._height === height) {
			consoleObservableLogger.debug(`>>> Entering setHeight(_height=${_height})`);
			return;
		}
		this._height = height;
		this.domNode.style.height = this._height;
	}

	public setTop(_top: number | string): void {
		const top = numberAsPixels(_top);
		consoleObservableLogger.debug(`setTop(_top=${_top}): top → ${top}`);
		if (this._top === top) {
			consoleObservableLogger.debug(`>>> Entering setTop(_top=${_top})`);
			return;
		}
		this._top = top;
		this.domNode.style.top = this._top;
	}

	public setLeft(_left: number | string): void {
		const left = numberAsPixels(_left);
		consoleObservableLogger.debug(`setLeft(_left=${_left}): left → ${left}`);
		if (this._left === left) {
			consoleObservableLogger.debug(`>>> Entering setLeft(_left=${_left})`);
			return;
		}
		this._left = left;
		this.domNode.style.left = this._left;
	}

	public setBottom(_bottom: number | string): void {
		const bottom = numberAsPixels(_bottom);
		consoleObservableLogger.debug(`setBottom(_bottom=${_bottom}): bottom → ${bottom}`);
		if (this._bottom === bottom) {
			consoleObservableLogger.debug(`>>> Entering setBottom(_bottom=${_bottom})`);
			return;
		}
		this._bottom = bottom;
		this.domNode.style.bottom = this._bottom;
	}

	public setRight(_right: number | string): void {
		const right = numberAsPixels(_right);
		consoleObservableLogger.debug(`setRight(_right=${_right}): right → ${right}`);
		if (this._right === right) {
			consoleObservableLogger.debug(`>>> Entering setRight(_right=${_right})`);
			return;
		}
		this._right = right;
		this.domNode.style.right = this._right;
	}

	public setPaddingTop(_paddingTop: number | string): void {
		const paddingTop = numberAsPixels(_paddingTop);
		consoleObservableLogger.debug(`setPaddingTop(_paddingTop=${_paddingTop}): paddingTop → ${paddingTop}`);
		if (this._paddingTop === paddingTop) {
			consoleObservableLogger.debug(`>>> Entering setPaddingTop(_paddingTop=${_paddingTop})`);
			return;
		}
		this._paddingTop = paddingTop;
		this.domNode.style.paddingTop = this._paddingTop;
		consoleObservableLogger.debug(`setPaddingTop(_paddingTop=${_paddingTop}): this._paddingTop → ${this._paddingTop}`);
	}

	public setPaddingLeft(_paddingLeft: number | string): void {
		const paddingLeft = numberAsPixels(_paddingLeft);
		consoleObservableLogger.debug(`setPaddingLeft(_paddingLeft=${_paddingLeft}): paddingLeft → ${paddingLeft}`);
		if (this._paddingLeft === paddingLeft) {
			consoleObservableLogger.debug(`>>> Entering setPaddingLeft(_paddingLeft=${_paddingLeft})`);
			return;
		}
		this._paddingLeft = paddingLeft;
		this.domNode.style.paddingLeft = this._paddingLeft;
		consoleObservableLogger.debug(`setPaddingLeft(_paddingLeft=${_paddingLeft}): this._paddingLeft → ${this._paddingLeft}`);
	}

	public setPaddingBottom(_paddingBottom: number | string): void {
		const paddingBottom = numberAsPixels(_paddingBottom);
		consoleObservableLogger.debug(`setPaddingBottom(_paddingBottom=${_paddingBottom}): paddingBottom → ${paddingBottom}`);
		if (this._paddingBottom === paddingBottom) {
			consoleObservableLogger.debug(`>>> Entering setPaddingBottom(_paddingBottom=${_paddingBottom})`);
			return;
		}
		this._paddingBottom = paddingBottom;
		this.domNode.style.paddingBottom = this._paddingBottom;
	}

	public setPaddingRight(_paddingRight: number | string): void {
		const paddingRight = numberAsPixels(_paddingRight);
		consoleObservableLogger.debug(`setPaddingRight(_paddingRight=${_paddingRight}): paddingRight → ${paddingRight}`);
		if (this._paddingRight === paddingRight) {
			consoleObservableLogger.debug(`>>> Entering setPaddingRight(_paddingRight=${_paddingRight})`);
			return;
		}
		this._paddingRight = paddingRight;
		this.domNode.style.paddingRight = this._paddingRight;
	}

	public setFontFamily(fontFamily: string): void {
		if (this._fontFamily === fontFamily) {
			consoleObservableLogger.debug(`>>> Entering setFontFamily(fontFamily=${fontFamily})`);
			return;
		}
		this._fontFamily = fontFamily;
		this.domNode.style.fontFamily = this._fontFamily;
	}

	public setFontWeight(fontWeight: string): void {
		if (this._fontWeight === fontWeight) {
			consoleObservableLogger.debug(`>>> Entering setFontWeight(fontWeight=${fontWeight})`);
			return;
		}
		this._fontWeight = fontWeight;
		this.domNode.style.fontWeight = this._fontWeight;
	}

	public setFontSize(_fontSize: number | string): void {
		const fontSize = numberAsPixels(_fontSize);
		consoleObservableLogger.debug(`setFontSize(_fontSize=${_fontSize}): fontSize → ${fontSize}`);
		if (this._fontSize === fontSize) {
			consoleObservableLogger.debug(`>>> Entering setFontSize(_fontSize=${_fontSize})`);
			return;
		}
		this._fontSize = fontSize;
		this.domNode.style.fontSize = this._fontSize;
	}

	public setFontStyle(fontStyle: string): void {
		if (this._fontStyle === fontStyle) {
			consoleObservableLogger.debug(`>>> Entering setFontStyle(fontStyle=${fontStyle})`);
			return;
		}
		this._fontStyle = fontStyle;
		this.domNode.style.fontStyle = this._fontStyle;
		consoleObservableLogger.debug(`setFontStyle(fontStyle=${fontStyle}): this._fontStyle → ${this._fontStyle}`);
	}

	public setFontFeatureSettings(fontFeatureSettings: string): void {
		if (this._fontFeatureSettings === fontFeatureSettings) {
			consoleObservableLogger.debug(`>>> Entering setFontFeatureSettings(fontFeatureSettings=${fontFeatureSettings})`);
			return;
		}
		this._fontFeatureSettings = fontFeatureSettings;
		this.domNode.style.fontFeatureSettings = this._fontFeatureSettings;
		consoleObservableLogger.debug(`setFontFeatureSettings(fontFeatureSettings=${fontFeatureSettings}): this._fontFeatureSettings → ${this._fontFeatureSettings}`);
	}

	public setFontVariationSettings(fontVariationSettings: string): void {
		if (this._fontVariationSettings === fontVariationSettings) {
			consoleObservableLogger.debug(`>>> Entering setFontVariationSettings(fontVariationSettings=${fontVariationSettings})`);
			return;
		}
		this._fontVariationSettings = fontVariationSettings;
		this.domNode.style.fontVariationSettings = this._fontVariationSettings;
		consoleObservableLogger.debug(`setFontVariationSettings(fontVariationSettings=${fontVariationSettings}): this._fontVariationSettings → ${this._fontVariationSettings}`);
	}

	public setTextDecoration(textDecoration: string): void {
		if (this._textDecoration === textDecoration) {
			consoleObservableLogger.debug(`>>> Entering setTextDecoration(textDecoration=${textDecoration})`);
			return;
		}
		this._textDecoration = textDecoration;
		this.domNode.style.textDecoration = this._textDecoration;
	}

	public setLineHeight(_lineHeight: number | string): void {
		const lineHeight = numberAsPixels(_lineHeight);
		consoleObservableLogger.debug(`setLineHeight(_lineHeight=${_lineHeight}): lineHeight → ${lineHeight}`);
		if (this._lineHeight === lineHeight) {
			consoleObservableLogger.debug(`>>> Entering setLineHeight(_lineHeight=${_lineHeight})`);
			return;
		}
		this._lineHeight = lineHeight;
		this.domNode.style.lineHeight = this._lineHeight;
		consoleObservableLogger.debug(`setLineHeight(_lineHeight=${_lineHeight}): this._lineHeight → ${this._lineHeight}`);
	}

	public setLetterSpacing(_letterSpacing: number | string): void {
		const letterSpacing = numberAsPixels(_letterSpacing);
		consoleObservableLogger.debug(`setLetterSpacing(_letterSpacing=${_letterSpacing}): letterSpacing → ${letterSpacing}`);
		if (this._letterSpacing === letterSpacing) {
			consoleObservableLogger.debug(`>>> Entering setLetterSpacing(_letterSpacing=${_letterSpacing})`);
			return;
		}
		this._letterSpacing = letterSpacing;
		this.domNode.style.letterSpacing = this._letterSpacing;
		consoleObservableLogger.debug(`setLetterSpacing(_letterSpacing=${_letterSpacing}): this._letterSpacing → ${this._letterSpacing}`);
	}

	public setClassName(className: string): void {
		if (this._className === className) {
			return;
		}
		this._className = className;
		this.domNode.className = this._className;
	}

	public toggleClassName(className: string, shouldHaveIt?: boolean): void {
		this.domNode.classList.toggle(className, shouldHaveIt);
		this._className = this.domNode.className;
	}

	public setDisplay(display: string): void {
		if (this._display === display) {
			consoleObservableLogger.debug(`>>> Entering setDisplay(display=${display})`);
			return;
		}
		this._display = display;
		this.domNode.style.display = this._display;
		consoleObservableLogger.debug(`setDisplay(display=${display}): this._display → ${this._display}`);
	}

	public setPosition(position: string): void {
		if (this._position === position) {
			consoleObservableLogger.debug(`>>> Entering setPosition(position=${position})`);
			return;
		}
		this._position = position;
		this.domNode.style.position = this._position;
		consoleObservableLogger.debug(`setPosition(position=${position}): this._position → ${this._position}`);
	}

	public setVisibility(visibility: string): void {
		if (this._visibility === visibility) {
			consoleObservableLogger.debug(`>>> Entering setVisibility(visibility=${visibility})`);
			return;
		}
		this._visibility = visibility;
		this.domNode.style.visibility = this._visibility;
	}

	public setColor(color: string): void {
		if (this._color === color) {
			consoleObservableLogger.debug(`>>> Entering setColor(color=${color})`);
			return;
		}
		this._color = color;
		this.domNode.style.color = this._color;
	}

	public setBackgroundColor(backgroundColor: string): void {
		if (this._backgroundColor === backgroundColor) {
			consoleObservableLogger.debug(`>>> Entering setBackgroundColor(backgroundColor=${backgroundColor})`);
			return;
		}
		this._backgroundColor = backgroundColor;
		this.domNode.style.backgroundColor = this._backgroundColor;
		consoleObservableLogger.debug(`setBackgroundColor(backgroundColor=${backgroundColor}): this._backgroundColor → ${this._backgroundColor}`);
	}

	public setLayerHinting(layerHint: boolean): void {
		if (this._layerHint === layerHint) {
			consoleObservableLogger.debug(`>>> Entering setLayerHinting(layerHint=${layerHint})`);
			return;
		}
		this._layerHint = layerHint;
		this.domNode.style.transform = this._layerHint ? 'translate3d(0px, 0px, 0px)' : '';
	}

	public setBoxShadow(boxShadow: string): void {
		if (this._boxShadow === boxShadow) {
			consoleObservableLogger.debug(`>>> Entering setBoxShadow(boxShadow=${boxShadow})`);
			return;
		}
		this._boxShadow = boxShadow;
		this.domNode.style.boxShadow = boxShadow;
	}

	public setContain(contain: 'none' | 'strict' | 'content' | 'size' | 'layout' | 'style' | 'paint'): void {
		if (this._contain === contain) {
			consoleObservableLogger.debug(`>>> Entering setContain(contain=${contain})`);
			return;
		}
		this._contain = contain;
		this.domNode.style.contain = this._contain;
	}

	public setAttribute(name: string, value: string): void {
		consoleObservableLogger.debug(`>>> Entering setAttribute(name=${name},value=${value})`);
		this.domNode.setAttribute(name, value);
		consoleObservableLogger.debug(`<<< Exiting setAttribute(name=${name},value=${value})`);
	}

	public removeAttribute(name: string): void {
		consoleObservableLogger.debug(`>>> Entering removeAttribute(name=${name})`);
		this.domNode.removeAttribute(name);
		consoleObservableLogger.debug(`<<< Exiting removeAttribute(name=${name})`);
	}

	public appendChild(child: FastDomNode<T>): void {
		consoleObservableLogger.debug(`>>> Entering appendChild(child=${child})`);
		this.domNode.appendChild(child.domNode);
		consoleObservableLogger.debug(`<<< Exiting appendChild(child=${child})`);
	}

	public removeChild(child: FastDomNode<T>): void {
		consoleObservableLogger.debug(`>>> Entering removeChild(child=${child})`);
		this.domNode.removeChild(child.domNode);
		consoleObservableLogger.debug(`<<< Exiting removeChild(child=${child})`);
	}
}

function numberAsPixels(value: number | string): string {
	consoleObservableLogger.debug(`>>> Entering numberAsPixels(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting numberAsPixels(value=${value})`);
	return (typeof value === 'number' ? `${value}px` : value);
}

export function createFastDomNode<T extends HTMLElement>(domNode: T): FastDomNode<T> {
	return new FastDomNode(domNode);
}
