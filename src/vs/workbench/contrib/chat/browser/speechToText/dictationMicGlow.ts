/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/dictationMicGlow.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { getWindow } from '../../../../../base/browser/dom.js';
import { Color } from '../../../../../base/common/color.js';
import { Event } from '../../../../../base/common/event.js';
import { DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { autorun, IObservable } from '../../../../../base/common/observable.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IColorTheme, IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { isDark } from '../../../../../platform/theme/common/theme.js';
import { inputBackground } from '../../../../../platform/theme/common/colors/inputColors.js';
import { chatDictationActiveMicGlow } from '../../common/widget/chatColors.js';
import { readVoiceGlowIntensity } from '../voiceClient/voiceGlow.js';
import { createVoiceRimLight, IVoiceRimLight } from '../voiceClient/voiceGlowController.js';
import { ChatSpeechToTextState, IChatSpeechToTextService, isDictationActiveOnSurface } from './chatSpeechToTextService.js';

export type DictationMicGlowPhase = 'off' | 'live' | 'settling';

/** `off` while preparing too, so the glow doesn't compete with the download ring. */
export function getDictationMicGlowPhase(state: ChatSpeechToTextState, isPreparingModel: boolean): DictationMicGlowPhase {
	if (isPreparingModel || state === ChatSpeechToTextState.Idle) {
		consoleObservableLogger.debug(`>>> Entering getDictationMicGlowPhase(state=${state},isPreparingModel=${isPreparingModel})`);
	consoleObservableLogger.debug(`<<< Exiting getDictationMicGlowPhase(state=${state},isPreparingModel=${isPreparingModel})`);
		return 'off';
	}
	return state === ChatSpeechToTextState.Recording ? 'live' : 'settling';
}

/**
 * Asymmetric, so the glow swells into speech but drifts back out of it. Tracking
 * the level symmetrically reads as a level meter rather than as ambient light.
 */
export function easeDictationMicLevel(current: number, target: number): number {
	consoleObservableLogger.debug(`>>> Entering easeDictationMicLevel(current=${current},target=${target})`);
	consoleObservableLogger.debug(`<<< Exiting easeDictationMicLevel(current=${current},target=${target})`);
	return current + (target - current) * (target > current ? 0.1 : 0.035);
}

/** Lifts quiet speech and clamps loud speech, so the glow breathes rather than flashes. */
export function shapeDictationMicLevel(level: number): number {
	consoleObservableLogger.debug(`>>> Entering shapeDictationMicLevel(level=${level})`);
	consoleObservableLogger.debug(`<<< Exiting shapeDictationMicLevel(level=${level})`);
	return Math.min(1, Math.pow(Math.min(1, Math.max(0, level)), 0.7) * 1.15);
}

/** Held while settling, and whenever no analyser is available. */
const RESTING_LEVEL = 0.12;

/** Held with reduced motion, so the glow is present but static. */
const REDUCED_MOTION_LEVEL = 0.45;

/**
 * The color the mic glow paints with, tuned exactly as Voice Mode tunes its
 * listening rim — so an open microphone reads the same whichever feature opened
 * it. Themes that pin `chat.dictationActiveMicGlow` are tuned the same way, so
 * the treatment stays consistent even when the accent doesn't.
 */
export function resolveDictationMicAccent(theme: IColorTheme): Color | undefined {
	consoleObservableLogger.debug(`>>> Entering resolveDictationMicAccent(theme=${theme})`);
	consoleObservableLogger.debug(`<<< Exiting resolveDictationMicAccent(theme=${theme})`);
	return theme.getColor(chatDictationActiveMicGlow);
}

/**
 * Adds audio-reactive feedback to a dictation microphone while recording, so an
 * open mic is obvious at a glance rather than being conveyed only by the filled
 * mic glyph.
 *
 * When a theme service is available the microphone wears the same rim light
 * Voice Mode paints on the chat input, scaled down to the button — so an open
 * microphone reads the same whichever feature opened it. Without one it falls
 * back to a flat inner glow drawn as a pseudo-element on `target`.
 */
export function setupDictationMicGlow(
	target: HTMLElement,
	service: IChatSpeechToTextService,
	accessibilityService: IAccessibilityService,
	isActive?: IObservable<boolean>,
	themeService?: IThemeService,
): IDisposable {
	const store = new DisposableStore();
	const window = getWindow(target);
	const dataArray = { value: undefined as Uint8Array | undefined };
	const rim = store.add(new MutableDisposable<IVoiceRimLight>());
	let animationFrame: number | undefined;
	let level = 0;

	const setLevel = (value: number, animate: boolean) => {
		level = value;
		target.style.setProperty('--dictation-mic-level', value.toFixed(3));
		if (animate) {
			rim.value?.drive(value);
		} else {
			rim.value?.driveStatic(value);
		}
		consoleObservableLogger.debug(`<<< Exiting setLevel(value=${value},animate=${animate})`);
	};

	const stopAnimation = () => {
		consoleObservableLogger.debug('>>> Entering stopAnimation()');
		if (animationFrame !== undefined) {
			window.cancelAnimationFrame(animationFrame);
			animationFrame = undefined;
			consoleObservableLogger.debug('<<< Exiting stopAnimation()');
		}
	};

	const animate = () => {
		consoleObservableLogger.debug('>>> Entering animate()');
		animationFrame = window.requestAnimationFrame(animate);
		// Reuses Voice Mode's reduction, so both features agree on what "level" means.
		const measured = service.state === ChatSpeechToTextState.Recording && service.analyserNode
			? readVoiceGlowIntensity(service.analyserNode, dataArray)
			: RESTING_LEVEL;
		setLevel(easeDictationMicLevel(level, shapeDictationMicLevel(measured)), true);
		consoleObservableLogger.debug('<<< Exiting animate()');
	};

	/**
	 * The rim is mounted only while the mic is open. It owns DOM, so leaving it
	 * mounted would keep a light layer (and its custom properties) on every idle
	 * microphone in the workbench.
	 */
	const syncRim = (lit: boolean) => {
		consoleObservableLogger.debug(`>>> Entering syncRim(lit=${lit})`);
		if (!themeService) {
			return;
		}
		if (!lit) {
			rim.clear();
			return;
		}
		const theme = themeService.getColorTheme();
		consoleObservableLogger.debug(`syncRim(lit=${lit}): theme → ${theme}`);
		const accent = resolveDictationMicAccent(theme);
		consoleObservableLogger.debug(`syncRim(lit=${lit}): accent → ${accent}`);
		if (!accent) {
			rim.clear();
			return;
		}
		const kind = isDark(theme.type) ? 'dark' : 'light';
		consoleObservableLogger.debug(`syncRim(lit=${lit}): kind → ${kind}`);
		const background = theme.getColor(inputBackground);
		consoleObservableLogger.debug(`syncRim(lit=${lit}): background → ${background}`);
		if (rim.value) {
			rim.value.refresh(accent, kind, background);
		} else {
			rim.value = createVoiceRimLight(target, accent, kind, 'cool', background);
		}
		consoleObservableLogger.debug(`<<< Exiting syncRim(lit=${lit})`);
	};

	const update = (active = isActive?.get() !== false) => {
		active = active && isDictationActiveOnSurface(service, 'chat');
		const phase = active ? getDictationMicGlowPhase(service.state, service.isPreparingModel) : 'off';
		target.classList.toggle('dictation-mic-active', phase !== 'off');
		target.classList.toggle('dictation-mic-settling', phase === 'settling');
		syncRim(phase !== 'off');

		// With reduced motion the glow still shows, just held at a steady level.
		if (phase === 'off' || accessibilityService.isMotionReduced()) {
			stopAnimation();
			setLevel(phase === 'off' ? 0 : REDUCED_MOTION_LEVEL, false);
			return;
		}
		if (animationFrame === undefined) {
			animationFrame = window.requestAnimationFrame(animate);
		}
	};

	store.add(Event.any<unknown>(service.onDidChangeState, service.onDidChangePreparingModel)(() => update()));
	store.add(accessibilityService.onDidChangeReducedMotion(() => update()));
	if (themeService) {
		store.add(themeService.onDidColorThemeChange(() => update()));
	}
	if (isActive) {
		store.add(autorun(reader => {
			update(isActive.read(reader));
		}));
	}
	store.add(toDisposable(() => {
		stopAnimation();
		target.classList.remove('dictation-mic-active', 'dictation-mic-settling');
		target.style.removeProperty('--dictation-mic-level');
	}));
	update();

	return store;
}
