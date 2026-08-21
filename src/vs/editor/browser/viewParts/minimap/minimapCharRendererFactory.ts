consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MinimapCharRenderer } from './minimapCharRenderer.js';
import { allCharCodes, Constants } from './minimapCharSheet.js';
import { prebakedMiniMaps } from './minimapPreBaked.js';
import { toUint8 } from '../../../../base/common/uint.js';

/**
 * Creates character renderers. It takes a 'scale' that determines how large
 * characters should be drawn. Using this, it draws data into a canvas and
 * then downsamples the characters as necessary for the current display.
 * This makes rendering more efficient, rather than drawing a full (tiny)
 * font, or downsampling in real-time.
 */
export class MinimapCharRendererFactory {
	private static lastCreated?: MinimapCharRenderer;
	private static lastFontFamily?: string;

	/**
	 * Creates a new character renderer factory with the given scale.
	 */
	public static create(scale: number, fontFamily: string) {
		consoleObservableLogger.debug(`>>> Entering create(scale=${scale},fontFamily=${fontFamily})`);
		// renderers are immutable. By default we'll 'create' a new minimap
		// character renderer whenever we switch editors, no need to do extra work.
		if (this.lastCreated && scale === this.lastCreated.scale && fontFamily === this.lastFontFamily) {
			return this.lastCreated;
		}

		let factory: MinimapCharRenderer;
		if (prebakedMiniMaps[scale]) {
			factory = new MinimapCharRenderer(prebakedMiniMaps[scale](), scale);
		} else {
			factory = MinimapCharRendererFactory.createFromSampleData(
				MinimapCharRendererFactory.createSampleData(fontFamily).data,
				scale
			);
		}

		consoleObservableLogger.debug(`create(scale=${scale},fontFamily=${fontFamily}): factory → ${factory}`);
		this.lastFontFamily = fontFamily;
		this.lastCreated = factory;
		consoleObservableLogger.debug(`create(scale=${scale},fontFamily=${fontFamily}): this.lastFontFamily → ${this.lastFontFamily}`);
		return factory;
	}

	/**
	 * Creates the font sample data, writing to a canvas.
	 */
	public static createSampleData(fontFamily: string): ImageData {
		const canvas = document.createElement('canvas');
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): canvas → ${canvas}`);
		const ctx = canvas.getContext('2d')!;
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): ctx → ${ctx}`);

		canvas.style.height = `${Constants.SAMPLED_CHAR_HEIGHT}px`;
		canvas.height = Constants.SAMPLED_CHAR_HEIGHT;
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): canvas.height → ${canvas.height}`);
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): canvas.width → ${canvas.width}`);
		canvas.width = Constants.CHAR_COUNT * Constants.SAMPLED_CHAR_WIDTH;
		canvas.style.width = Constants.CHAR_COUNT * Constants.SAMPLED_CHAR_WIDTH + 'px';

		ctx.fillStyle = '#ffffff';
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): ctx.fillStyle → ${ctx.fillStyle}`);
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): ctx.font → ${ctx.font}`);
		consoleObservableLogger.debug(`createSampleData(fontFamily=${fontFamily}): ctx.textBaseline → ${ctx.textBaseline}`);
		ctx.font = `bold ${Constants.SAMPLED_CHAR_HEIGHT}px ${fontFamily}`;
		ctx.textBaseline = 'middle';

		let x = 0;
		for (const code of allCharCodes) {
			consoleObservableLogger.debug(`>>> Entering createSampleData(fontFamily=${fontFamily})`);
			ctx.fillText(String.fromCharCode(code), x, Constants.SAMPLED_CHAR_HEIGHT / 2);
			consoleObservableLogger.debug(`<<< Exiting createSampleData(fontFamily=${fontFamily})`);
			x += Constants.SAMPLED_CHAR_WIDTH;
		}

		return ctx.getImageData(0, 0, Constants.CHAR_COUNT * Constants.SAMPLED_CHAR_WIDTH, Constants.SAMPLED_CHAR_HEIGHT);
	}

	/**
	 * Creates a character renderer from the canvas sample data.
	 */
	public static createFromSampleData(source: Uint8ClampedArray, scale: number): MinimapCharRenderer {
		const expectedLength =
			Constants.SAMPLED_CHAR_HEIGHT * Constants.SAMPLED_CHAR_WIDTH * Constants.RGBA_CHANNELS_CNT * Constants.CHAR_COUNT;
		if (source.length !== expectedLength) {
			consoleObservableLogger.debug(`>>> Entering createFromSampleData(source=${source},scale=${scale})`);
			consoleObservableLogger.debug(`<<< Exiting createFromSampleData(source=${source},scale=${scale})`);
			throw new Error('Unexpected source in MinimapCharRenderer');
		}

		const charData = MinimapCharRendererFactory._downsample(source, scale);
		consoleObservableLogger.debug(`createFromSampleData(source=${source},scale=${scale}): charData → ${charData}`);
		return new MinimapCharRenderer(charData, scale);
	}

	private static _downsampleChar(
		source: Uint8ClampedArray,
		sourceOffset: number,
		dest: Uint8ClampedArray,
		destOffset: number,
		scale: number
	): number {
		const width = Constants.BASE_CHAR_WIDTH * scale;
		const height = Constants.BASE_CHAR_HEIGHT * scale;

		let targetIndex = destOffset;
		let brightest = 0;
		consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): brightest → ${brightest}`);

		// This is essentially an ad-hoc rescaling algorithm. Standard approaches
		// like bicubic interpolation are awesome for scaling between image sizes,
		// but don't work so well when scaling to very small pixel values, we end
		// up with blurry, indistinct forms.
		//
		// The approach taken here is simply mapping each source pixel to the target
		// pixels, and taking the weighted values for all pixels in each, and then
		// averaging them out. Finally we apply an intensity boost in _downsample,
		// since when scaling to the smallest pixel sizes there's more black space
		// which causes characters to be much less distinct.
		for (let y = 0; y < height; y++) {
			consoleObservableLogger.debug(`>>> Entering _downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale})`);
			// 1. For this destination pixel, get the source pixels we're sampling
			// from (x1, y1) to the next pixel (x2, y2)
			const sourceY1 = (y / height) * Constants.SAMPLED_CHAR_HEIGHT;
			consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceY1 → ${sourceY1}`);
			const sourceY2 = ((y + 1) / height) * Constants.SAMPLED_CHAR_HEIGHT;
			consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceY2 → ${sourceY2}`);

			for (let x = 0; x < width; x++) {
				const sourceX1 = (x / width) * Constants.SAMPLED_CHAR_WIDTH;
				consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceX1 → ${sourceX1}`);
				const sourceX2 = ((x + 1) / width) * Constants.SAMPLED_CHAR_WIDTH;
				consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceX2 → ${sourceX2}`);

				// 2. Sample all of them, summing them up and weighting them. Similar
				// to bilinear interpolation.
				let value = 0;
				let samples = 0;
				for (let sy = sourceY1; sy < sourceY2; sy++) {
					const sourceRow = sourceOffset + Math.floor(sy) * Constants.RGBA_SAMPLED_ROW_WIDTH;
					consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceRow → ${sourceRow}`);
					const yBalance = 1 - (sy - Math.floor(sy));
					consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): yBalance → ${yBalance}`);
					for (let sx = sourceX1; sx < sourceX2; sx++) {
						const xBalance = 1 - (sx - Math.floor(sx));
						consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): xBalance → ${xBalance}`);
						const sourceIndex = sourceRow + Math.floor(sx) * Constants.RGBA_CHANNELS_CNT;
						consoleObservableLogger.debug(`_downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale}): sourceIndex → ${sourceIndex}`);

						const weight = xBalance * yBalance;
						samples += weight;
						value += ((source[sourceIndex] * source[sourceIndex + 3]) / 255) * weight;
					}
				}

				const final = value / samples;
				brightest = Math.max(brightest, final);
				dest[targetIndex++] = toUint8(final);
			consoleObservableLogger.debug(`<<< Exiting _downsampleChar(source=${source},sourceOffset=${sourceOffset},dest=${dest},destOffset=${destOffset},scale=${scale})`);
			}
		}

		return brightest;
	}

	private static _downsample(data: Uint8ClampedArray, scale: number): Uint8ClampedArray {
		const pixelsPerCharacter = Constants.BASE_CHAR_HEIGHT * scale * Constants.BASE_CHAR_WIDTH * scale;
		const resultLen = pixelsPerCharacter * Constants.CHAR_COUNT;
		consoleObservableLogger.debug(`_downsample(data=${data},scale=${scale}): resultLen → ${resultLen}`);
		const result = new Uint8ClampedArray(resultLen);
		consoleObservableLogger.debug(`_downsample(data=${data},scale=${scale}): result → ${result}`);

		let resultOffset = 0;
		consoleObservableLogger.debug(`_downsample(data=${data},scale=${scale}): resultOffset → ${resultOffset}`);
		let sourceOffset = 0;
		let brightest = 0;
		consoleObservableLogger.debug(`_downsample(data=${data},scale=${scale}): brightest → ${brightest}`);
		for (let charIndex = 0; charIndex < Constants.CHAR_COUNT; charIndex++) {
			consoleObservableLogger.debug(`>>> Entering _downsample(data=${data},scale=${scale})`);
			brightest = Math.max(brightest, this._downsampleChar(data, sourceOffset, result, resultOffset, scale));
			resultOffset += pixelsPerCharacter;
			consoleObservableLogger.debug(`<<< Exiting _downsample(data=${data},scale=${scale})`);
			sourceOffset += Constants.SAMPLED_CHAR_WIDTH * Constants.RGBA_CHANNELS_CNT;
		}

		if (brightest > 0) {
			const adjust = 255 / brightest;
			for (let i = 0; i < resultLen; i++) {
				result[i] *= adjust;
			}
		}

		return result;
	}
}
