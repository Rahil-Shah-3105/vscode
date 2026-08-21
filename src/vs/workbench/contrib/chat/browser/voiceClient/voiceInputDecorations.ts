/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { DomScrollableElement } from '../../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { IObservable, IReader, autorun } from '../../../../../base/common/observable.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { ScrollbarVisibility } from '../../../../../base/common/scrollable.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { isDark } from '../../../../../platform/theme/common/theme.js';
import { IMicCaptureService } from './micCaptureService.js';
import { ITtsPlaybackService } from './ttsPlaybackService.js';
import { readVoiceGlowIntensity, resolveVoiceGlowColors, shouldRenderVoiceInputGlow, VoiceGlowState } from './voiceGlow.js';
import { createVoiceGlowController, IVoiceGlowController } from './voiceGlowController.js';
import { IVoiceSessionController } from './voiceSessionController.js';

import './media/voiceInputDecorations.css';
consoleObservableLogger = new ConsoleObservableLogger();

export interface IVoiceInputDecorationsServices {
	readonly voiceSessionController: IVoiceSessionController;
	readonly ttsPlaybackService: ITtsPlaybackService;
	readonly micCaptureService: IMicCaptureService;
	readonly configurationService: IConfigurationService;
	readonly keybindingService: IKeybindingService;
	readonly themeService: IThemeService;
	readonly accessibilityService: IAccessibilityService;
}

export interface IVoiceInputDecorationsOptions {
	/** Input container for the transcript overlay. */
	readonly inputContainer: HTMLElement;
	/** Container that receives the ambient glow. Defaults to {@link inputContainer}. */
	readonly glowContainer?: HTMLElement;
	/** Whether this surface is active/visible. */
	readonly isActive: IObservable<boolean>;
	/** Current text in the input. Voice placeholders are hidden while it is non-empty. */
	readonly inputValue?: IObservable<string>;
	/** Explicit ownership for surfaces that do not yet have a resource. */
	readonly isOwner?: IObservable<boolean>;
	/** Surface resource, compared with the voice target to avoid misrouting. */
	readonly getCurrentResource?: () => URI | undefined;
	/**
	 * The single chat input voice mode is bound to. Only the surface whose
	 * {@link getCurrentResource} matches this renders the glow/transcript, so
	 * voice is active in exactly one input at a time even when several sessions
	 * are visible.
	 */
	readonly currentVoiceInputResource?: IObservable<URI | undefined>;
}

/**
 * Adds the voice transcript overlay and audio-reactive glow to a chat input.
 * Shared by the active-session `ChatView` and new-session composer.
 *
 * Decorations show only while this surface is active and voice targets it.
 */
export function setupVoiceInputDecorations(services: IVoiceInputDecorationsServices, options: IVoiceInputDecorationsOptions): IDisposable {
	const { voiceSessionController, ttsPlaybackService, micCaptureService, configurationService, keybindingService, themeService, accessibilityService } = services;
	const { inputContainer: inputContainerEl, isActive } = options;
	const glowContainerEl = options.glowContainer ?? inputContainerEl;
	const isSurfaceOwner = (reader: IReader): boolean => {
		consoleObservableLogger.debug(`>>> Entering setupVoiceInputDecorations(services=${services},options=${options})`);
		if (options.isOwner) {
			consoleObservableLogger.debug(`>>> Entering isSurfaceOwner(reader=${reader})`);
			return options.isOwner.read(reader);
		}
		const owner = options.currentVoiceInputResource?.read(reader);
		consoleObservableLogger.debug(`isSurfaceOwner(reader=${reader}): owner → ${owner}`);
		const current = options.getCurrentResource?.();
		consoleObservableLogger.debug(`isSurfaceOwner(reader=${reader}): current → ${current}`);
		consoleObservableLogger.error(`Exception in setupVoiceInputDecorations(services=${services},options=${options}): ${(error as Error).message}`, error);
		consoleObservableLogger.debug(`<<< Exiting setupVoiceInputDecorations(services=${services},options=${options})`);
		return !!current && !!owner && isEqual(current, owner);
	};

	const store = new DisposableStore();
	consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): store → ${store}`);

	inputContainerEl.style.position = 'relative';

	const transcriptOverlay = dom.$('.voice-transcript-overlay');
	const transcriptScrollable = store.add(new DomScrollableElement(transcriptOverlay, {
		horizontal: ScrollbarVisibility.Hidden,
		vertical: ScrollbarVisibility.Auto,
	}));
	const transcriptOverlayNode = transcriptScrollable.getDomNode();
	consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): transcriptOverlay → ${transcriptOverlay}`);
	consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): transcriptScrollable → ${transcriptScrollable}`);
	consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): transcriptOverlayNode → ${transcriptOverlayNode}`);
	transcriptOverlayNode.classList.add('voice-transcript-overlay-scrollable');
	transcriptOverlayNode.style.display = 'none';
	inputContainerEl.append(transcriptOverlayNode);

	// --- Audio-reactive glow ---
	const win = dom.getWindow(glowContainerEl);
	consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): win → ${win}`);
	let animFrameId: number | undefined;
	const glowDataArrayRef: { value: Uint8Array | undefined } = { value: undefined };
	let glowController: IVoiceGlowController;
	try {
		glowController = store.add(createVoiceGlowController(
			glowContainerEl,
			() => isDark(themeService.getColorTheme().type) ? 'dark' : 'light',
			() => resolveVoiceGlowColors(themeService.getColorTheme()),
		));
	} catch (error) {
		store.dispose();
		throw error;
	}
	store.add(themeService.onDidColorThemeChange(() => glowController.refreshTheme()));
	const startGlowAnimation = () => {
		consoleObservableLogger.debug('>>> Entering startGlowAnimation()');
		if (animFrameId !== undefined) {
			return;
		}
		const animate = () => {
			consoleObservableLogger.debug('>>> Entering animate()');
			animFrameId = win.requestAnimationFrame(animate);
			const voiceState = voiceSessionController.voiceState.get();

			consoleObservableLogger.debug(`animate(): voiceState → ${voiceState}`);
			const analyser = ttsPlaybackService.analyserNode
				?? (voiceState === 'listening' ? micCaptureService.analyserNode : null)
				?? null;
			const intensity = readVoiceGlowIntensity(analyser, glowDataArrayRef);
			consoleObservableLogger.debug(`animate(): analyser → ${analyser}`);
			consoleObservableLogger.debug(`animate(): intensity → ${intensity}`);

			glowController.render(voiceState, intensity, accessibilityService.isMotionReduced());
			consoleObservableLogger.debug('<<< Exiting animate()');
		};
		animFrameId = win.requestAnimationFrame(animate);
		consoleObservableLogger.debug('<<< Exiting startGlowAnimation()');
	};
	const stopGlowAnimation = () => {
		consoleObservableLogger.debug('>>> Entering stopGlowAnimation()');
		if (animFrameId !== undefined) {
			win.cancelAnimationFrame(animFrameId);
			animFrameId = undefined;
		}
		glowController.clear();
		consoleObservableLogger.debug(`stopGlowAnimation(): animFrameId → ${animFrameId}`);
	};

	store.add(autorun(reader => {
		const connected = voiceSessionController.isConnected.read(reader);
		const voiceState = voiceSessionController.voiceState.read(reader);
		const active = isActive.read(reader);
		const ownsVoice = isSurfaceOwner(reader);
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): ownsVoice → ${ownsVoice}`);
		// A muted mic isn't heard, so the listening rim would misleadingly react to
		// the user's voice; treat muted-listening as idle (no glow) until unmuted.
		// Only read the mute observable while listening, so idle/disconnected surfaces
		// don't depend on it.
		const glowState: VoiceGlowState = voiceState === 'listening' && voiceSessionController.isMuted.read(reader) ? 'idle' : voiceState;
		if (shouldRenderVoiceInputGlow(connected, active, ownsVoice, glowState)) {
			startGlowAnimation();
		} else {
			stopGlowAnimation();
		}
	}));
	store.add({ dispose: () => stopGlowAnimation() });

	// --- Transcript rendering ---
	store.add(autorun(reader => {
		const turns = voiceSessionController.transcriptTurns.read(reader);
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): turns → ${turns}`);
		const connected = voiceSessionController.isConnected.read(reader);
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): connected → ${connected}`);
		const voiceState = voiceSessionController.voiceState.read(reader);
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): voiceState → ${voiceState}`);
		const active = isActive.read(reader);
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): active → ${active}`);
		const hasInput = (options.inputValue?.read(reader).length ?? 0) > 0;
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): hasInput → ${hasInput}`);
		const showTranscript = configurationService.getValue<boolean>('agents.voice.showTranscript') !== false;
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): showTranscript → ${showTranscript}`);
		const visible = turns.filter(t => t.text.length > 0 || (t.speaker === 'user' && t.isPartial));
		consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): visible → ${visible}`);

		if (!connected || !active || !isSurfaceOwner(reader)) {
			transcriptOverlayNode.style.display = 'none';
			transcriptOverlayNode.classList.remove('has-transcript');
			return;
		}

		if (visible.length === 0 || !showTranscript) {
			if (hasInput) {
				transcriptOverlayNode.style.display = 'none';
				transcriptOverlayNode.classList.remove('has-transcript');
				return;
			}
			const handsFree = configurationService.getValue<boolean>('agents.voice.handsFree') === true;
			consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): handsFree → ${handsFree}`);
			if (!showTranscript && voiceState === 'listening') {
				// Transcript is disabled: surface a minimal "Listening..." overlay
				// while listening so the user has feedback. Cleared in any other state.
				transcriptOverlayNode.style.display = '';
				transcriptOverlayNode.classList.remove('has-transcript');
				transcriptOverlay.replaceChildren();
				const listening = dom.$('span.listening');
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): listening → ${listening}`);
				listening.textContent = voiceSessionController.isMuted.read(reader)
					? localize('voiceMode.mutedUnmuteToSpeak', "Unmute to speak...")
					: localize('voiceMode.listening', "Listening...");
				transcriptOverlay.append(listening);
				transcriptScrollable.scanDomNode();
			} else if (!showTranscript && voiceState === 'speaking') {
				// Transcript is disabled: hint that the user can interrupt playback.
				transcriptOverlayNode.style.display = '';
				transcriptOverlayNode.classList.remove('has-transcript');
				transcriptOverlay.replaceChildren();
				const hint = dom.$('span.partial');
				const kb = keybindingService.lookupKeybinding('agentsVoice.pushToTalk');
				const kbLabel = kb?.getLabel();
				hint.textContent = kbLabel
					? localize('voiceMode.bargeInHint', "Speak or use {0}", kbLabel)
					: localize('voiceMode.bargeInHintNoKb', "Speak to barge in");
				transcriptOverlay.append(hint);
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): hint.textContent → ${hint.textContent}`);
				transcriptScrollable.scanDomNode();
			} else if (voiceState === 'idle' && visible.length === 0 && showTranscript && !handsFree) {
				transcriptOverlayNode.style.display = '';
				transcriptOverlayNode.classList.remove('has-transcript');
				transcriptOverlay.replaceChildren();
				const hint = dom.$('span.partial');
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): hint → ${hint}`);
				const kb = keybindingService.lookupKeybinding('agentsVoice.pushToTalk');
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): kb → ${kb}`);
				const kbLabel = kb?.getLabel();
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): kbLabel → ${kbLabel}`);
				hint.textContent = kbLabel
					? localize('voiceMode.pttOrBargeInHint', "Press {0} to talk or barge in", kbLabel)
					: localize('voiceMode.clickMicOrBargeInHint', "Click voice mode to talk or barge in");
				transcriptOverlay.append(hint);
				transcriptScrollable.scanDomNode();
			} else {
				transcriptOverlayNode.style.display = 'none';
				transcriptOverlayNode.classList.remove('has-transcript');
			}
			return;
		}

		transcriptOverlayNode.style.display = '';
		transcriptOverlayNode.classList.add('has-transcript');
		// Show only the latest visible turn.
		const lastTurn = visible[visible.length - 1];
		const contentElements: HTMLElement[] = [];
		if (lastTurn.speaker === 'user') {
			const span = dom.$('span');
			consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): span → ${span}`);
			if (lastTurn.isPartial) {
				const committedPart = lastTurn.committed || '';
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): committedPart → ${committedPart}`);
				const unsurePart = lastTurn.text.slice(committedPart.length);
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): unsurePart → ${unsurePart}`);
				if (committedPart) {
					const c = dom.$('span.committed');
					consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): c → ${c}`);
					c.textContent = committedPart;
					span.append(c);
					consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): c.textContent → ${c.textContent}`);
				}
				const u = dom.$('span.partial');
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): u → ${u}`);
				u.textContent = unsurePart + '\u2589';
				span.append(u);
			} else {
				span.className = 'committed';
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): span.className → ${span.className}`);
				consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): span.textContent → ${span.textContent}`);
				span.textContent = lastTurn.text;
			}
			contentElements.push(span);
		} else {
			const div = dom.$('div.assistant-text');
			consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): div → ${div}`);
			div.textContent = lastTurn.text;
			contentElements.push(div);
			consoleObservableLogger.debug(`setupVoiceInputDecorations(services=${services},options=${options}): div.textContent → ${div.textContent}`);
		}
		transcriptOverlay.replaceChildren(...contentElements);
		transcriptScrollable.scanDomNode();
		transcriptScrollable.setScrollPosition({ scrollTop: 0 });
	}));

	return store;
}
