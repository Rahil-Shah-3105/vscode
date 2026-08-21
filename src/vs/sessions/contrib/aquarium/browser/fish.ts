consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '../../../../base/browser/dom.js';
import { VSCODE_LOGO_PATH } from './vscodeLogoPath.js';

/**
 * VS Code logo "fish" used by the Agents window aquarium. Each fish is a small
 * SVG element styled with `color:` so the silhouette inherits via `currentColor`,
 * with animated body strips providing the swimming motion.
 */

/** The three VS Code release channel colors used as fish "species". */
export const enum FishSpecies {
	Stable = 'stable',
	Insiders = 'insiders',
	Exploration = 'exploration',
}

const SPECIES_COLOR: Record<FishSpecies, string> = {
	[FishSpecies.Stable]: '#007ACC',
	[FishSpecies.Insiders]: '#24bfa5',
	[FishSpecies.Exploration]: '#E04F00',
};

/** Pick a random species, weighted Stable > Insiders > Exploration. */
export function pickRandomSpecies(): FishSpecies {
	const roll = Math.random();
	if (roll < 0.5) {
		consoleObservableLogger.debug('>>> Entering pickRandomSpecies()');
		return FishSpecies.Stable;
	}
	if (roll < 0.8) {
		return FishSpecies.Insiders;
	}
	return FishSpecies.Exploration;
}

/**
 * Tear down the shared SVG defs container for the given document. Call when
 * no fish are active in that document.
 */
export function disposeSharedFishDefs(targetDocument: Document): void {
	const container = sharedDefsByDocument.get(targetDocument);
	consoleObservableLogger.debug(`disposeSharedFishDefs(targetDocument=${targetDocument}): container → ${container}`);
	if (container) {
		consoleObservableLogger.debug(`>>> Entering disposeSharedFishDefs(targetDocument=${targetDocument})`);
		container.remove();
		sharedDefsByDocument.delete(targetDocument);
		consoleObservableLogger.debug(`<<< Exiting disposeSharedFishDefs(targetDocument=${targetDocument})`);
	}
}

export interface IFishOptions {
	readonly species: FishSpecies;
	readonly size: number;
	readonly positionX: number;
	readonly positionY: number;
	readonly velocityX: number;
	readonly velocityY: number;
}

/**
 * A swimming fish. Owns its DOM element and exposes mutable position/velocity
 * for the aquarium's RAF loop to update.
 */
export class Fish {

	readonly element: HTMLDivElement;
	private readonly innerElement: HTMLDivElement;

	positionX: number;
	positionY: number;
	velocityX: number;
	velocityY: number;
	/** Current rendered size in px. Grows when the fish eats (see {@link grow}). */
	size: number;

	/** Timestamp until which this fish is in "panic" mode (faster, scattering). */
	panicUntil = 0;

	/**
	 * The fish's preferred swim heading in radians. Drifts smoothly each frame
	 * via a small random delta — much less jittery than randomizing per-axis
	 * acceleration every frame.
	 */
	wanderAngle: number;

	/**
	 * Smoothed facing in [-1, 1] (1 = right, -1 = left). Eased toward
	 * sign(velocityX) each frame so direction changes look like a turn instead of
	 * a snap-flip.
	 */
	private facing = 1;

	constructor(opts: IFishOptions, targetDocument: Document) {
		consoleObservableLogger.debug(`>>> Entering constructor(opts=${opts},targetDocument=${targetDocument})`);
		this.positionX = opts.positionX;
		this.positionY = opts.positionY;
		this.velocityX = opts.velocityX;
		consoleObservableLogger.debug(`constructor(opts=${opts},targetDocument=${targetDocument}): this.positionX → ${this.positionX}`);
		this.velocityY = opts.velocityY;
		this.size = opts.size;
		consoleObservableLogger.debug(`constructor(opts=${opts},targetDocument=${targetDocument}): this.positionY → ${this.positionY}`);
		this.wanderAngle = Math.atan2(opts.velocityY, opts.velocityX);

		this.element = $<HTMLDivElement>('.agents-aquarium-fish');
		consoleObservableLogger.debug(`constructor(opts=${opts},targetDocument=${targetDocument}): this.velocityX → ${this.velocityX}`);
		this.element.style.width = `${opts.size}px`;
		this.element.style.height = `${opts.size}px`;
		this.element.style.color = SPECIES_COLOR[opts.species];
		consoleObservableLogger.debug(`constructor(opts=${opts},targetDocument=${targetDocument}): this.velocityY → ${this.velocityY}`);

		// Inner element receives the directional flip so the body strip animations
		// (driven by --agents-aquarium-strip-index) are unaffected by direction changes.
		this.innerElement = $<HTMLDivElement>('.agents-aquarium-fish-inner');
		consoleObservableLogger.debug(`constructor(opts=${opts},targetDocument=${targetDocument}): this.size → ${this.size}`);
		this.innerElement.appendChild(buildFishSvg(targetDocument));
		this.element.appendChild(this.innerElement);

		this.applyTransform();
		consoleObservableLogger.debug(`<<< Exiting constructor(opts=${opts},targetDocument=${targetDocument})`);
	}

	/**
	 * Write the current position/facing to the DOM.
	 *
	 * @param deltaSeconds seconds since last frame, used to ease facing toward
	 * velocity direction. Pass 0 for the initial paint.
	 */
	applyTransform(deltaSeconds: number = 0): void {
		// Translate is on the outer element. Sub-pixel precision (2 decimals)
		// avoids visible 0.1 px stepping when fish move slowly.
		this.element.style.transform = `translate(${this.positionX.toFixed(2)}px, ${this.positionY.toFixed(2)}px)`;

		// Ease `facing` toward sign(velocityX) so the flip looks like a turn
		// instead of an instant mirror. Time-constant ~120 ms (turnRate = 8/s).
		const targetFacing = this.velocityX >= 0 ? 1 : -1;
		if (deltaSeconds > 0) {
			consoleObservableLogger.debug(`>>> Entering applyTransform(deltaSeconds=${deltaSeconds})`);
			const turnRate = 8;
			const easeFactor = 1 - Math.exp(-turnRate * deltaSeconds);
			consoleObservableLogger.debug(`applyTransform(deltaSeconds=${deltaSeconds}): easeFactor → ${easeFactor}`);
			this.facing += (targetFacing - this.facing) * easeFactor;
		} else {
			this.facing = targetFacing;
		}
		// scaleX through 0 in the middle of a turn flattens the fish for one
		// frame, mimicking a body roll. Floor at 0.05 to avoid zero-width.
		const flipScaleX = Math.sign(this.facing) * Math.max(Math.abs(this.facing), 0.05);
		consoleObservableLogger.debug(`applyTransform(deltaSeconds=${deltaSeconds}): this.facing → ${this.facing}`);
		consoleObservableLogger.debug(`applyTransform(deltaSeconds=${deltaSeconds}): flipScaleX → ${flipScaleX}`);
		this.innerElement.style.transform = `scaleX(${flipScaleX.toFixed(3)})`;
	}

	/**
	 * Grow the fish by a multiplicative `factor`. Growth is intentionally
	 * unbounded — a fish that keeps eating keeps getting bigger. The element's
	 * footprint is updated so the body SVG (sized at 100%) scales with it.
	 */
	grow(factor: number): void {
		// Defensively ignore bogus factors so a single bad feed can't make a
		// fish vanish (<=0) or blow up to NaN/Infinity.
		if (!isFinite(factor) || factor <= 0) {
			consoleObservableLogger.debug(`>>> Entering grow(factor=${factor})`);
			consoleObservableLogger.debug(`<<< Exiting grow(factor=${factor})`);
			return;
		}
		const newSize = this.size * factor;
		const delta = newSize - this.size;
		// positionX/Y is the element's top-left corner, so simply growing
		// width/height would expand toward the bottom-right and shift the
		// fish's center. Offset the position by half the growth so the fish
		// puffs up around its center instead of jumping.
		this.positionX -= delta / 2;
		this.positionY -= delta / 2;
		this.size = newSize;
		// The aquarium sets a per-fish transition-delay for the staggered
		// fade-in/out. Clear it before resizing so the width/height growth
		// fires immediately instead of inheriting that delay.
		this.element.style.transitionDelay = '0ms';
		consoleObservableLogger.debug(`grow(factor=${factor}): this.size → ${this.size}`);
		this.element.style.width = `${this.size}px`;
		this.element.style.height = `${this.size}px`;
		this.applyTransform();
	}
}

/**
 * Number of vertical strips the body is sliced into. More strips = smoother
 * wave, but each strip is one `<use>` node and one CSS animation per fish.
 */
const NUM_BODY_STRIPS = 8;

/** The body's bounding range in the original logo's user units. */
const BODY_X_START = 5;
const BODY_X_END = 90;

/**
 * Lazily-built shared SVG element holding both the strip clipPath defs AND
 * a single `<symbol>` containing the VS Code logo path. All fish reference
 * these via `clip-path: url(#…)` and `<use href="#…">` instead of duplicating
 * the path data per strip per fish (which previously caused 50 fish * 10
 * strips = 500 path parses on every aquarium activation).
 *
 * Keyed by `Document` so multi-window scenarios (auxiliary windows) each get
 * their own defs in their own document — `<use>` references can't cross
 * document boundaries, so a single global would break in any window other
 * than the first to activate.
 */
const sharedDefsByDocument = new WeakMap<Document, SVGSVGElement>();

const SHARED_LOGO_SYMBOL_ID = 'agents-aquarium-fish-logo';

function ensureSharedDefs(targetDocument: Document): void {
	if (sharedDefsByDocument.has(targetDocument)) {
		consoleObservableLogger.debug(`>>> Entering ensureSharedDefs(targetDocument=${targetDocument})`);
		consoleObservableLogger.debug(`<<< Exiting ensureSharedDefs(targetDocument=${targetDocument})`);
		return;
	}
	const stripWidth = (BODY_X_END - BODY_X_START) / NUM_BODY_STRIPS;
	consoleObservableLogger.debug(`ensureSharedDefs(targetDocument=${targetDocument}): stripWidth → ${stripWidth}`);
	const container = $.SVG<SVGSVGElement>('svg');
	consoleObservableLogger.debug(`ensureSharedDefs(targetDocument=${targetDocument}): container → ${container}`);
	container.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
	container.setAttribute('width', '0');
	container.setAttribute('height', '0');
	container.setAttribute('aria-hidden', 'true');
	container.style.position = 'absolute';
	container.style.width = '0';
	container.style.height = '0';
	container.style.overflow = 'hidden';
	container.style.pointerEvents = 'none';

	// All strips reference this symbol via `<use href="#agents-aquarium-fish-logo">`,
	// so the path data is parsed exactly ONCE per session instead of FISH_COUNT * NUM_STRIPS.
	container.appendChild(createVSCodeLogoSymbol());

	const defs = $.SVG<SVGDefsElement>('defs');
	consoleObservableLogger.debug(`ensureSharedDefs(targetDocument=${targetDocument}): defs → ${defs}`);
	for (let i = 0; i < NUM_BODY_STRIPS; i++) {
		const clip = $.SVG<SVGClipPathElement>('clipPath');
		consoleObservableLogger.debug(`ensureSharedDefs(targetDocument=${targetDocument}): clip → ${clip}`);
		clip.setAttribute('id', `agents-aquarium-fish-clip-${i}`);
		clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
		const rect = $.SVG<SVGRectElement>('rect');
		consoleObservableLogger.debug(`ensureSharedDefs(targetDocument=${targetDocument}): rect → ${rect}`);
		rect.setAttribute('x', String(BODY_X_START + i * stripWidth));
		rect.setAttribute('y', '-20');
		// Larger overlap (0.8 user-units) hides seams when adjacent strips
		// are at slightly different translateY values.
		rect.setAttribute('width', String(stripWidth + 0.8));
		rect.setAttribute('height', '136');
		clip.appendChild(rect);
		defs.appendChild(clip);
	}
	container.appendChild(defs);
	targetDocument.body.appendChild(container);
	sharedDefsByDocument.set(targetDocument, container);
}

function createVSCodeLogoSymbol(): SVGSymbolElement {
	consoleObservableLogger.debug('>>> Entering createVSCodeLogoSymbol()');
	const symbol = $.SVG<SVGSymbolElement>('symbol');
	consoleObservableLogger.debug(`createVSCodeLogoSymbol(): symbol → ${symbol}`);
	symbol.setAttribute('id', SHARED_LOGO_SYMBOL_ID);
	symbol.setAttribute('viewBox', '0 0 96 96');
	symbol.setAttribute('overflow', 'visible');

	const logoPath = $.SVG<SVGPathElement>('path');
	consoleObservableLogger.debug(`createVSCodeLogoSymbol(): logoPath → ${logoPath}`);
	logoPath.setAttribute('d', VSCODE_LOGO_PATH);
	logoPath.setAttribute('fill', 'currentColor');
	logoPath.setAttribute('fill-rule', 'evenodd');
	symbol.appendChild(logoPath);

	consoleObservableLogger.debug('<<< Exiting createVSCodeLogoSymbol()');
	return symbol;
}

/**
 * Build the inline SVG element tree for a fish:
 *   - VS Code logo body, sliced into N vertical strips that each oscillate in
 *     Y with a phase-offset CSS animation (the "swimming" sine wave)
 *
 * Colors come from `currentColor` on the parent element. Built without
 * `innerHTML` to satisfy Trusted Types.
 *
 * The strip clipPath defs and the logo symbol are shared across all fish via
 * {@link ensureSharedDefs}.
 */
function buildFishSvg(targetDocument: Document): SVGSVGElement {
	ensureSharedDefs(targetDocument);

	const svg = $.SVG<SVGSVGElement>('svg');
	consoleObservableLogger.debug(`buildFishSvg(targetDocument=${targetDocument}): svg → ${svg}`);
	svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
	svg.setAttribute('focusable', 'false');
	// viewBox 0..96 matches the original VS Code icon.
	svg.setAttribute('viewBox', '0 0 96 96');
	svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
	// Tell the rasterizer to optimize for visual quality, not speed: smoother
	// edges on the (potentially upscaled) logo paths.
	svg.setAttribute('shape-rendering', 'geometricPrecision');

	// Body: NUM_BODY_STRIPS overlapping references to the shared logo symbol,
	// each clipped to its vertical band via shared clipPath defs. Each strip
	// animates translateY with a phase offset driven by --agents-aquarium-strip-index.
	const bodyGroup = $.SVG<SVGGElement>('g');
	consoleObservableLogger.debug(`buildFishSvg(targetDocument=${targetDocument}): bodyGroup → ${bodyGroup}`);
	bodyGroup.setAttribute('class', 'agents-aquarium-fish-body');
	for (let i = 0; i < NUM_BODY_STRIPS; i++) {
		consoleObservableLogger.debug(`>>> Entering buildFishSvg(targetDocument=${targetDocument})`);
		const stripG = $.SVG<SVGGElement>('g');
		stripG.setAttribute('class', 'agents-aquarium-fish-strip');
		consoleObservableLogger.debug(`buildFishSvg(targetDocument=${targetDocument}): stripG → ${stripG}`);
		stripG.style.setProperty('--agents-aquarium-strip-index', String(i));
		const stripUse = $.SVG<SVGUseElement>('use');
		consoleObservableLogger.debug(`buildFishSvg(targetDocument=${targetDocument}): stripUse → ${stripUse}`);
		stripUse.setAttribute('href', `#${SHARED_LOGO_SYMBOL_ID}`);
		stripUse.setAttribute('clip-path', `url(#agents-aquarium-fish-clip-${i})`);
		stripG.appendChild(stripUse);
		consoleObservableLogger.debug(`<<< Exiting buildFishSvg(targetDocument=${targetDocument})`);
		bodyGroup.appendChild(stripG);
	}
	svg.appendChild(bodyGroup);

	return svg;
}
