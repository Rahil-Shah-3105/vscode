consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { addDisposableListener } from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';
import { IStorageService, StorageScope } from '../../../../../platform/storage/common/storage.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { localize } from '../../../../../nls.js';
import { AgentsVoiceStorageKeys } from '../../../../contrib/agentsVoice/common/agentsVoice.js';
import { createPcmCaptureNode } from '../pcmCaptureWorklet.js';
import { mainWindow } from '../../../../../base/browser/window.js';

export const IMicCaptureService = createDecorator<IMicCaptureService>('micCaptureService');

export function getMediaCaptureWindow(targetWindow: Window & typeof globalThis): Window & typeof globalThis {
	consoleObservableLogger.debug(`>>> Entering getMediaCaptureWindow(targetWindow=${targetWindow})`);
	consoleObservableLogger.debug(`<<< Exiting getMediaCaptureWindow(targetWindow=${targetWindow})`);
	return targetWindow === mainWindow ? targetWindow : mainWindow;
}

/** Number of samples buffered per 32 ms voice capture chunk at 16 kHz, matching one Silero VAD frame. */
export const MIC_CAPTURE_CHUNK_SIZE = 512;

export function isMicrophonePermissionDeniedError(error: unknown): boolean {
	consoleObservableLogger.debug(`>>> Entering isMicrophonePermissionDeniedError(error=${error})`);
	consoleObservableLogger.debug(`<<< Exiting isMicrophonePermissionDeniedError(error=${error})`);
	return (error instanceof DOMException || error instanceof Error) && error.name === 'NotAllowedError';
}

/**
 * Per-PTT-press diagnostic emitted after `pttUp` once the diagnostic
 * window closes. Logged + sent to backend so we can correlate frontend
 * audio bookkeeping with backend ASR results via `turnId`.
 *
 * Drain model: after `pttUp` the service keeps streaming audio chunks
 * for a fixed "drain window" (~500ms by default). The drain ends as
 * soon as it has shipped enough samples to cover the window (or a
 * fallback timer trips if `onaudioprocess` stops firing). Only AFTER
 * the drain has closed does `_onPttEnd` fire. The diagnostic window is
 * intentionally LONGER than the drain window so any audio still
 * produced after drain end (within the diagnostic window) is counted
 * as `postReleaseCallbacks` -- a direct signal that the drain window
 * is too short for this device/load and the fix needs to extend it.
 *
 * Field interpretation:
 *  - `drainChunks` / `drainSamples` => audio captured during the drain
 *    window and shipped to the backend. Non-zero in normal operation.
 *  - `postReleaseCallbacks > 0` => the WebAudio pipeline produced more
 *    audio AFTER the drain window closed but before the diagnostic
 *    window. This audio was DROPPED; if it happens often the drain
 *    window needs to grow.
 *  - `drainSkippedBy*` > 0 => the drain was muted or AEC-suppressed.
 *    Tail audio for that press was lost; investigate the mute / AEC
 *    suppression path rather than the drain window.
 *  - `pttUpWithoutCapture` => pttUp arrived while mic was not capturing.
 *  - `releasedDuringAcquire` => user released while mic was still being
 *    acquired; no audio was ever recorded for this press.
 */
export interface IPttDiagnostic {
	readonly turnId: string;
	readonly msHeld: number;
	readonly chunksSent: number;
	readonly samplesSent: number;
	readonly drainFired: boolean;
	readonly drainChunks: number;
	readonly drainSamples: number;
	readonly drainWindowMs: number;
	readonly drainSkippedByMute: number;
	readonly drainSkippedBySuppression: number;
	readonly postReleaseCallbacks: number;
	readonly postReleaseSamples: number;
	readonly postReleaseSkippedByMute: number;
	readonly postReleaseSkippedBySuppression: number;
	readonly postReleaseWindowMs: number;
	readonly releasedDuringAcquire: boolean;
	readonly pttUpWithoutCapture: boolean;
}

export interface IMicCaptureService {
	readonly _serviceBrand: undefined;

	/**
	 * Store a window reference for later lazy mic acquisition without actually
	 * acquiring the microphone. The mic is acquired on `pttDown()` and released
	 * on `pttUp()`.
	 */
	prepare(window: Window & typeof globalThis): void;

	/** Start capturing audio from the microphone. */
	startCapture(window: Window & typeof globalThis): Promise<void>;

	/** Stop capturing and release mic resources. */
	stopCapture(): void;

	readonly isCapturing: boolean;

	/**
	 * Fired when a PTT segment begins (mic ready). The boolean payload is the
	 * `passive` flag captured at the corresponding `pttDown` call (see there).
	 */
	readonly onPttStart: Event<boolean>;

	/** Fired during PTT hold with base64-encoded raw PCM16 chunks. */
	readonly onPttAudioChunk: Event<string>;

	/** Fired when a PTT segment ends. All chunks have been sent before this fires. */
	readonly onPttEnd: Event<void>;

	/**
	 * Fired after the diagnostic window closes (~1s after `pttUp`) with
	 * per-press telemetry. Always fires AFTER `onPttEnd` for normal
	 * presses. Used for tail-loss diagnosis; safe to ignore for normal
	 * operation.
	 */
	readonly onPttDiagnostic: Event<IPttDiagnostic>;

	/** The AnalyserNode for visualisation, available while capturing. */
	readonly analyserNode: AnalyserNode | undefined;

	// --- PTT ---
	/**
	 * Begin a PTT segment. Lazily acquires the microphone if not already
	 * capturing. Returns a promise that resolves once the mic is ready to
	 * record (or rejects if acquisition fails).
	 *
	 * `turnId` is an opaque per-press identifier propagated into the
	 * eventual `onPttDiagnostic` payload for correlation with backend logs.
	 * Pass empty string when no correlation is needed.
	 *
	 * `passive` marks this press as a hands-free barge-in listen (mic opened
	 * during assistant playback, not a real user press). It is captured
	 * immutably at call time and carried on the `onPttStart` emission. This
	 * stays correct even if the caller's own state changes during the async
	 * mic acquire.
	 */
	pttDown(turnId: string, passive?: boolean): Promise<void>;

	/**
	 * End a PTT segment. Sends any remaining audio chunks, then fires pttEnd.
	 */
	pttUp(): void;

	/**
	 * Abort the current PTT segment WITHOUT firing ``onPttEnd`` and WITHOUT
	 * tearing down the warm mic. Used when the backend ends the turn itself
	 * (server VAD silence / stop phrase): streaming stops immediately for this
	 * press so no further audio is shipped, but no client ``ptt_end`` is
	 * emitted for the turn. Safe to call when no press is active.
	 */
	abortPtt(): void;

	// --- Mute / AEC suppression ---
	isMuted: boolean;

	/** Suppress mic output until the given timestamp (AEC gating). */
	suppressUntil(timestamp: number): void;
}

export class MicCaptureService extends Disposable implements IMicCaptureService {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	private _window: (Window & typeof globalThis) | undefined;
	private _micStream: MediaStream | null = null;
	private _micCtx: AudioContext | undefined;
	private _workletNode: AudioWorkletNode | undefined;
	private _analyserNode: AnalyserNode | undefined;
	private _isCapturing = false;
	private _captureGeneration = 0;
	private _capturePromise: Promise<void> | undefined;
	private _pttGeneration = 0;
	private _pttHeld = false;
	private _pttStreaming = false;
	private _isMuted = false;
	private _suppressUntilTs = 0;
	private _pttAcquiring = false;
	private _pttReleasedDuringAcquire = false;

	// --- Hardware mute detection. ---
	// A hardware microphone kill switch (e.g. on Framework laptops) leaves
	// `getUserMedia` succeeding with a track whose `muted` flag is set, so no
	// acquisition error surfaces. Track the mute state to warn the user.
	private readonly _micTrackListeners = this._register(new DisposableStore());
	private _micMutedNotified = false;

	// --- Drain state (post-release continued streaming). ---
	// Drain length is enforced primarily by counting samples shipped
	// since `pttUp` (immune to main-thread jitter that would skew a
	// pure wall-clock timer). The fallback timer guards against the
	// `onaudioprocess` callback being throttled or stopping entirely.
	private static readonly _PTT_DRAIN_WINDOW_MS = 500;
	private _pttDrainTargetSamples = 0;
	private _pttDrainSamplesSent = 0;
	private _pttDrainFallbackTimer: ReturnType<typeof setTimeout> | undefined;

	// --- Per-press diagnostic counters (reset on pttDown). ---
	// Diagnostic window MUST be > drain window so any audio still
	// produced after drain end is observable as `postReleaseCallbacks`.
	private static readonly _DIAG_POST_RELEASE_WINDOW_MS = 1000;
	private _diagTurnId = '';
	private _diagPttDownTs = 0;
	private _diagPttUpTs = 0;
	private _diagChunksSent = 0;
	private _diagSamplesSent = 0;
	private _diagDrainFired = false;
	private _diagDrainChunks = 0;
	private _diagDrainSamples = 0;
	private _diagDrainSkippedByMute = 0;
	private _diagDrainSkippedBySuppression = 0;
	private _diagPostReleaseCallbacks = 0;
	private _diagPostReleaseSamples = 0;
	private _diagPostReleaseSkippedByMute = 0;
	private _diagPostReleaseSkippedBySuppression = 0;
	private _diagReleasedDuringAcquire = false;
	private _diagPttUpWithoutCapture = false;
	private _diagFireTimer: ReturnType<typeof setTimeout> | undefined;

	private readonly _onPttStart = this._register(new Emitter<boolean>());
	readonly onPttStart: Event<boolean> = this._onPttStart.event;

	private readonly _onPttAudioChunk = this._register(new Emitter<string>());
	readonly onPttAudioChunk: Event<string> = this._onPttAudioChunk.event;

	private readonly _onPttEnd = this._register(new Emitter<void>());
	readonly onPttEnd: Event<void> = this._onPttEnd.event;

	private readonly _onPttDiagnostic = this._register(new Emitter<IPttDiagnostic>());
	readonly onPttDiagnostic: Event<IPttDiagnostic> = this._onPttDiagnostic.event;

	get isCapturing(): boolean { return this._isCapturing; }
	get analyserNode(): AnalyserNode | undefined { return this._analyserNode; }

	get isMuted(): boolean { return this._isMuted; }
	set isMuted(value: boolean) { this._isMuted = value; }

	suppressUntil(timestamp: number): void {
		consoleObservableLogger.debug(`>>> Entering suppressUntil(timestamp=${timestamp})`);
		consoleObservableLogger.debug(`suppressUntil(timestamp=${timestamp}): this._suppressUntilTs → ${this._suppressUntilTs}`);
		this._suppressUntilTs = timestamp;
	}

	protected getMediaCaptureWindow(targetWindow: Window & typeof globalThis): Window & typeof globalThis {
		return getMediaCaptureWindow(targetWindow);
	}

	prepare(window: Window & typeof globalThis): void {
		consoleObservableLogger.debug(`>>> Entering prepare(window=${window})`);
		this._window = this.getMediaCaptureWindow(window);
		consoleObservableLogger.debug(`<<< Exiting prepare(window=${window})`);
	}

	async pttDown(turnId: string, passive: boolean = false): Promise<void> {
		if (this._pttHeld) { return; }
		const pttGeneration = ++this._pttGeneration;
		// If a previous press is still in its drain window, finish it
		// now: cancel the fallback timer, mark streaming closed, fire
		// `_onPttEnd`. Otherwise the backend would keep the prior turn
		// open and our new turn would race against it.
		//
		// This is also a required ordering guarantee: flushing the
		// drain (and its `_onPttEnd`) before this turn's `_onPttStart`
		// fires below keeps the wire order `ptt_end`(prev) then
		// `ptt_start`(next). `ptt_end` carries no turn_id, so the backend
		// relies on that order to end the correct turn and never the
		// freshly opened one. Keep `_finishDrain()` ahead of every
		// `_onPttStart.fire()` path if this method is refactored.
		this._finishDrain();
		// If a previous press's diagnostic hasn't fired yet (back-to-back
		// presses inside the diagnostic window), emit it now so it
		// isn't overwritten by this press's reset.
		this._flushPendingDiagnostic();
		this._resetDiagnosticCounters(turnId);
		this._pttHeld = true;
		this._pttStreaming = true;
		consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._pttHeld → ${this._pttHeld}`);
		this._pttReleasedDuringAcquire = false;
		this._isMuted = false;
		consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._pttStreaming → ${this._pttStreaming}`);

		if (this._isCapturing) {
			consoleObservableLogger.debug(`>>> Entering pttDown(turnId=${turnId},passive=${passive})`);
			consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._pttReleasedDuringAcquire → ${this._pttReleasedDuringAcquire}`);
			this._onPttStart.fire(passive);
			consoleObservableLogger.error(`Exception in pttDown(turnId=${turnId},passive=${passive}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting pttDown(turnId=${turnId},passive=${passive})`);
			return;
		}
		if (!this._window) { return; }
		consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._isMuted → ${this._isMuted}`);
		if (this._pttAcquiring) { return; }

		this._pttAcquiring = true;
		try {
			consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._pttAcquiring → ${this._pttAcquiring}`);
			await this.startCapture(this._window);
		} catch (err) {
			if (pttGeneration !== this._pttGeneration) {
				return;
			}
			this._pttHeld = false;
			this._pttStreaming = false;
			this._pttReleasedDuringAcquire = false;
			throw err;
		} finally {
			if (pttGeneration === this._pttGeneration) {
				this._pttAcquiring = false;
			}
		}
		if (pttGeneration !== this._pttGeneration || !this._isCapturing || !this._pttHeld) {
			this._pttReleasedDuringAcquire = false;
			return;
		}
		this._onPttStart.fire(passive);

		if (this._pttReleasedDuringAcquire) {
			this._pttReleasedDuringAcquire = false;
			this._pttStreaming = false;
			this._diagReleasedDuringAcquire = true;
			this._onPttEnd.fire();
			this.stopCapture();
			this._scheduleDiagnosticFire();
			consoleObservableLogger.debug(`pttDown(turnId=${turnId},passive=${passive}): this._diagReleasedDuringAcquire → ${this._diagReleasedDuringAcquire}`);
		}
	}

	pttUp(): void {
		if (!this._pttHeld) { return; }

		if (this._pttAcquiring) {
			consoleObservableLogger.debug('>>> Entering pttUp()');
			this._pttReleasedDuringAcquire = true;
			this._diagReleasedDuringAcquire = true;
			consoleObservableLogger.debug(`pttUp(): this._pttReleasedDuringAcquire → ${this._pttReleasedDuringAcquire}`);
			this._diagPttUpTs = Date.now();
			this._scheduleDiagnosticFire();
		consoleObservableLogger.debug(`pttUp(): this._diagReleasedDuringAcquire → ${this._diagReleasedDuringAcquire}`);
			return;
		}

		if (!this._isCapturing) {
			this._pttHeld = false;
			this._pttStreaming = false;
			consoleObservableLogger.debug(`pttUp(): this._pttHeld → ${this._pttHeld}`);
			this._diagPttUpWithoutCapture = true;
			this._diagPttUpTs = Date.now();
			consoleObservableLogger.debug(`pttUp(): this._pttStreaming → ${this._pttStreaming}`);
			this._scheduleDiagnosticFire();
		consoleObservableLogger.debug(`pttUp(): this._diagPttUpWithoutCapture → ${this._diagPttUpWithoutCapture}`);
			return;
		}

		this._pttHeld = false;
		this._diagPttUpTs = Date.now();
		// Start drain: keep `_pttStreaming` true so subsequent
		// `onaudioprocess` callbacks continue to ship audio. End the
		// drain once we've shipped a full window of samples, OR after
		// the fallback timer trips if `onaudioprocess` stops firing.
		const sampleRate = this._micCtx?.sampleRate ?? 16000;
		this._pttDrainTargetSamples = Math.ceil(
			sampleRate * MicCaptureService._PTT_DRAIN_WINDOW_MS / 1000
		);
		this._pttDrainSamplesSent = 0;
		this._pttDrainFallbackTimer = setTimeout(() => {
			consoleObservableLogger.debug(`pttUp(): this._pttDrainSamplesSent → ${this._pttDrainSamplesSent}`);
			this._pttDrainFallbackTimer = undefined;
			this._finishDrain();
		}, MicCaptureService._PTT_DRAIN_WINDOW_MS + 250);
		consoleObservableLogger.debug(`pttUp(): this._pttDrainFallbackTimer → ${this._pttDrainFallbackTimer}`);
		this._scheduleDiagnosticFire();
	}

	abortPtt(): void {
		if (!this._pttHeld && !this._pttStreaming) { return; }
		// Cancel any in-flight drain and stop streaming immediately. Unlike
		// `pttUp()` this runs NO post-release drain and fires NO `_onPttEnd`:
		// the backend already ended the turn, so we must not ship more audio
		// for it nor emit our own ptt_end. The mic/AudioContext stays warm for
		// the next press.
		if (this._pttDrainFallbackTimer) {
			consoleObservableLogger.debug('>>> Entering abortPtt()');
			clearTimeout(this._pttDrainFallbackTimer);
			this._pttDrainFallbackTimer = undefined;
		}
		this._pttDrainTargetSamples = 0;
		consoleObservableLogger.debug(`abortPtt(): this._pttDrainFallbackTimer → ${this._pttDrainFallbackTimer}`);
		consoleObservableLogger.debug(`abortPtt(): this._pttDrainTargetSamples → ${this._pttDrainTargetSamples}`);
		this._pttDrainSamplesSent = 0;
		this._pttGeneration++;
		this._pttAcquiring = false;
		consoleObservableLogger.debug(`abortPtt(): this._pttDrainSamplesSent → ${this._pttDrainSamplesSent}`);
		this._pttHeld = false;
		this._pttStreaming = false;
		consoleObservableLogger.debug(`abortPtt(): this._pttAcquiring → ${this._pttAcquiring}`);
		this._pttReleasedDuringAcquire = false;
		// Still emit the per-press diagnostic (keyed by turnId), matching pttUp.
		this._diagPttUpTs = Date.now();
		consoleObservableLogger.debug(`abortPtt(): this._pttHeld → ${this._pttHeld}`);
		this._scheduleDiagnosticFire();
	}

	async startCapture(window: Window & typeof globalThis): Promise<void> {
		const captureWindow = this.getMediaCaptureWindow(window);
		consoleObservableLogger.debug(`startCapture(window=${window}): captureWindow → ${captureWindow}`);
		this._window = captureWindow;
		if (this._isCapturing) { return; }
		if (this._capturePromise) {
			consoleObservableLogger.debug(`>>> Entering startCapture(window=${window})`);
			consoleObservableLogger.debug(`startCapture(window=${window}): this._window → ${this._window}`);
			consoleObservableLogger.debug(`<<< Exiting startCapture(window=${window})`);
			return this._capturePromise;
		}
		const capturePromise = this._startCapture(captureWindow);
		consoleObservableLogger.debug(`startCapture(window=${window}): capturePromise → ${capturePromise}`);
		this._capturePromise = capturePromise;
		try {
			await capturePromise;
			consoleObservableLogger.debug(`startCapture(window=${window}): this._capturePromise → ${this._capturePromise}`);
		} finally {
			if (this._capturePromise === capturePromise) {
				this._capturePromise = undefined;
			}
		}
	}

	private async _startCapture(window: Window & typeof globalThis): Promise<void> {
		const captureGeneration = this._captureGeneration;
		const deviceId = this.storageService.get(AgentsVoiceStorageKeys.MicrophoneDevice, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_startCapture(window=${window}): deviceId → ${deviceId}`);
		const audioConstraints: MediaTrackConstraints = {
			channelCount: 1,
			sampleRate: 16000,
			echoCancellation: true,
			noiseSuppression: true,
		};
		if (deviceId) {
			consoleObservableLogger.debug(`>>> Entering _startCapture(window=${window})`); const _start = Date.now();
			consoleObservableLogger.error(`Exception in _startCapture(window=${window}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _startCapture(window=${window})`);
			audioConstraints.deviceId = { exact: deviceId };
		}

		consoleObservableLogger.debug(`_startCapture(window=${window}): audioConstraints.deviceId → ${audioConstraints.deviceId}`);
		let micStream: MediaStream;
		try {
			micStream = await window.navigator.mediaDevices.getUserMedia({
				audio: audioConstraints,
			});
		} catch (err) {
			// If the stored device is unavailable (unplugged/stale ID), fall back
			// to system default. Only retry on device-specific errors.
			const isDeviceError = deviceId && err instanceof DOMException &&
				(err.name === 'OverconstrainedError' || err.name === 'NotFoundError');
			if (isDeviceError) {
				this.logService.warn(`[mic] Preferred device ${deviceId.slice(0, 8)}… unavailable, falling back to default`);
				delete audioConstraints.deviceId;
				try {
					micStream = await window.navigator.mediaDevices.getUserMedia({
						audio: audioConstraints,
					});
				} catch (retryErr) {
					this._notifyMicPermissionDenied(retryErr);
					throw retryErr;
				}
			} else {
				this._notifyMicPermissionDenied(err);
				throw err;
			}
		}
		if (captureGeneration !== this._captureGeneration) {
			micStream.getTracks().forEach(track => track.stop());
			return;
		}
		this._micStream = micStream;

		consoleObservableLogger.debug(`_startCapture(window=${window}): this._micStream → ${this._micStream}`);
		const cleanupFailedCapture = () => {
			consoleObservableLogger.debug('>>> Entering cleanupFailedCapture()');
			if (this._micStream === micStream) {
				this._stopCaptureResources();
			} else {
				micStream.getTracks().forEach(track => track.stop());
				consoleObservableLogger.debug('<<< Exiting cleanupFailedCapture()');
			}
		};

		let ctx: AudioContext;
		let source: MediaStreamAudioSourceNode;
		try {
			// Detect a hardware-muted microphone (e.g. a physical kill switch).
			// `getUserMedia` succeeds in this case but the track produces silence,
			// so without this check PTT would appear to work while capturing nothing.
			this._micTrackListeners.clear();
			this._micMutedNotified = false;
			const audioTrack = micStream.getAudioTracks()[0];
			consoleObservableLogger.debug(`_startCapture(window=${window}): audioTrack → ${audioTrack}`);
			consoleObservableLogger.debug(`_startCapture(window=${window}): this._micMutedNotified → ${this._micMutedNotified}`);
			if (audioTrack) {
				if (audioTrack.muted) {
					this._notifyMicrophoneMuted();
				}
				this._micTrackListeners.add(addDisposableListener(audioTrack, 'mute', () => this._notifyMicrophoneMuted()));
				this._micTrackListeners.add(addDisposableListener(audioTrack, 'unmute', () => { this._micMutedNotified = false; }));
			}

			if (!this._micCtx) {
				this._micCtx = new window.AudioContext({ sampleRate: 16000 });
			}
			ctx = this._micCtx;
			source = ctx.createMediaStreamSource(micStream);

			const analyser = ctx.createAnalyser();
			consoleObservableLogger.debug(`_startCapture(window=${window}): analyser → ${analyser}`);
			analyser.fftSize = 256;
			source.connect(analyser);
			consoleObservableLogger.debug(`_startCapture(window=${window}): analyser.fftSize → ${analyser.fftSize}`);
			this._analyserNode = analyser;
		} catch (err) {
			cleanupFailedCapture();
			consoleObservableLogger.debug(`_startCapture(window=${window}): this._analyserNode → ${this._analyserNode}`);
			throw err;
		}

		const captureNodePromise = createPcmCaptureNode(window, ctx, MIC_CAPTURE_CHUNK_SIZE, samples => {
			const nowTs = Date.now();
			const ptUpTs = this._diagPttUpTs;
			// A callback is a "drain" callback while we're still in the
			// drain window after release: _pttStreaming is true (drain
			// hasn't finished) AND _pttHeld is false (user released).
			const isDrainCallback = this._pttStreaming && !this._pttHeld;
			// A callback is "post-release" once drain has finished
			// (_pttStreaming flipped to false in _finishDrain) but we're
			// still inside the wider diagnostic window. Audio in this
			// window is currently DROPPED; the count is our signal that
			// the drain window is too short.
			const inDiagWindow =
				ptUpTs > 0 &&
				!this._pttHeld &&
				nowTs <= ptUpTs + MicCaptureService._DIAG_POST_RELEASE_WINDOW_MS;
			const isPostReleaseCallback = !this._pttStreaming && inDiagWindow;

			if (this._isMuted) {
				consoleObservableLogger.debug(`_startCapture(window=${window}): nowTs → ${nowTs}`);
				if (isDrainCallback) { this._diagDrainSkippedByMute++; }
				if (isPostReleaseCallback) { this._diagPostReleaseSkippedByMute++; }
				return;
			}

			if (nowTs < this._suppressUntilTs) {
				if (isDrainCallback) { this._diagDrainSkippedBySuppression++; }
				if (isPostReleaseCallback) { this._diagPostReleaseSkippedBySuppression++; }
				return;
			}

			if (!this._pttStreaming) {
				if (isPostReleaseCallback) {
					this._diagPostReleaseCallbacks++;
					this._diagPostReleaseSamples += samples.length;
				}
				return;
			}

			const b64 = encodeRawPcm16Base64(samples, this._window!);
			this._diagChunksSent++;
			this._diagSamplesSent += samples.length;
			if (isDrainCallback) {
				consoleObservableLogger.debug(`_startCapture(window=${window}): b64 → ${b64}`);
				this._diagDrainFired = true;
				this._diagDrainChunks++;
				consoleObservableLogger.debug(`_startCapture(window=${window}): this._diagDrainFired → ${this._diagDrainFired}`);
				this._diagDrainSamples += samples.length;
				this._pttDrainSamplesSent += samples.length;
			}
			this._onPttAudioChunk.fire(b64);

			// End the drain as soon as we've shipped a full window of
			// audio. Doing this AFTER firing the chunk guarantees the
			// final drain chunk reaches the backend before `_onPttEnd`.
			if (isDrainCallback && this._pttDrainSamplesSent >= this._pttDrainTargetSamples) {
				this._finishDrain();
			}
		});

		let node: AudioWorkletNode;
		try {
			node = (await captureNodePromise).node;
		} catch (err) {
			cleanupFailedCapture();
			throw err;
		}

		// stopCapture() may have run while the worklet module was loading.
		if (this._micCtx !== ctx) {
			try { node.disconnect(); } catch { /* ignore */ }
			consoleObservableLogger.info(`_startCapture(window=${window}): API call took ${Date.now() - _start} ms`);
			return;
		}

		try {
			this._workletNode = node;
			source.connect(node);
			consoleObservableLogger.debug(`_startCapture(window=${window}): this._workletNode → ${this._workletNode}`);
			node.connect(ctx.destination);
			this._isCapturing = true;
		} catch (err) {
			cleanupFailedCapture();
			consoleObservableLogger.debug(`_startCapture(window=${window}): this._isCapturing → ${this._isCapturing}`);
			throw err;
		}
	}

	private _notifyMicPermissionDenied(err: unknown): void {
		if (isMicrophonePermissionDeniedError(err)) {
			consoleObservableLogger.debug(`>>> Entering _notifyMicPermissionDenied(err=${err})`);
			this.notificationService.notify({
				severity: Severity.Error,
				message: localize('mic.permissionDenied', "Microphone access was denied. Grant microphone permission in your system settings to use Voice Mode."),
			});
				consoleObservableLogger.debug(`<<< Exiting _notifyMicPermissionDenied(err=${err})`);
		}
	}

	private _notifyMicrophoneMuted(): void {
		if (this._micMutedNotified) {
			consoleObservableLogger.debug('>>> Entering _notifyMicrophoneMuted()');
			consoleObservableLogger.debug('<<< Exiting _notifyMicrophoneMuted()');
			return;
		}
		this._micMutedNotified = true;
		this.logService.warn('[mic] Microphone track is muted — likely a hardware mute switch is enabled');
		this.notificationService.notify({
			severity: Severity.Warning,
			message: localize('mic.hardwareMuted', "Your microphone appears to be muted or disabled, possibly by a hardware switch. Voice Mode won't hear you until it's re-enabled."),
		});
		consoleObservableLogger.debug(`_notifyMicrophoneMuted(): this._micMutedNotified → ${this._micMutedNotified}`);
	}

	private _stopCaptureResources(): void {
		this._captureGeneration++;
		this._capturePromise = undefined;
		if (this._workletNode) {
			consoleObservableLogger.debug('>>> Entering _stopCaptureResources()');
			consoleObservableLogger.debug(`_stopCaptureResources(): this._capturePromise → ${this._capturePromise}`);
			this._workletNode.port.onmessage = null;
			try { this._workletNode.disconnect(); } catch { /* ignore */ }
			this._workletNode = undefined;
		}
		this._analyserNode = undefined;
		consoleObservableLogger.debug(`_stopCaptureResources(): this._workletNode → ${this._workletNode}`);
		consoleObservableLogger.debug(`_stopCaptureResources(): this._analyserNode → ${this._analyserNode}`);
		this._micCtx?.close();
		this._micCtx = undefined;
		if (this._micStream) {
			consoleObservableLogger.debug(`_stopCaptureResources(): this._micCtx → ${this._micCtx}`);
			this._micStream.getTracks().forEach(t => t.stop());
			this._micStream = null;
		}
		this._micTrackListeners.clear();
		consoleObservableLogger.debug(`_stopCaptureResources(): this._micStream → ${this._micStream}`);
		this._micMutedNotified = false;
		this._isCapturing = false;
		consoleObservableLogger.debug(`_stopCaptureResources(): this._micMutedNotified → ${this._micMutedNotified}`);
	}

	stopCapture(): void {
		this._stopCaptureResources();
		this._pttGeneration++;
		this._pttAcquiring = false;
		// Cancel any in-flight drain; do NOT fire `_onPttEnd` here
		// because callers (reconnect / disconnect / dispose) have
		// already torn down or are about to tear down the backend
		// connection.
		if (this._pttDrainFallbackTimer) {
			consoleObservableLogger.debug('>>> Entering stopCapture()');
			consoleObservableLogger.debug(`stopCapture(): this._pttAcquiring → ${this._pttAcquiring}`);
			clearTimeout(this._pttDrainFallbackTimer);
			this._pttDrainFallbackTimer = undefined;
		}
		this._pttDrainTargetSamples = 0;
		consoleObservableLogger.debug(`stopCapture(): this._pttDrainFallbackTimer → ${this._pttDrainFallbackTimer}`);
		consoleObservableLogger.debug(`stopCapture(): this._pttDrainTargetSamples → ${this._pttDrainTargetSamples}`);
		this._pttDrainSamplesSent = 0;
		this._pttHeld = false;
		this._pttStreaming = false;
		consoleObservableLogger.debug(`stopCapture(): this._pttDrainSamplesSent → ${this._pttDrainSamplesSent}`);
		consoleObservableLogger.debug(`stopCapture(): this._pttReleasedDuringAcquire → ${this._pttReleasedDuringAcquire}`);
		this._pttReleasedDuringAcquire = false;
	}

	override dispose(): void {
		if (this._diagFireTimer) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			clearTimeout(this._diagFireTimer);
			consoleObservableLogger.debug('<<< Exiting dispose()');
			this._diagFireTimer = undefined;
		}
		if (this._pttDrainFallbackTimer) {
			consoleObservableLogger.debug(`dispose(): this._diagFireTimer → ${this._diagFireTimer}`);
			clearTimeout(this._pttDrainFallbackTimer);
			this._pttDrainFallbackTimer = undefined;
		}
		this.stopCapture();
		consoleObservableLogger.debug(`dispose(): this._pttDrainFallbackTimer → ${this._pttDrainFallbackTimer}`);
		super.dispose();
	}

	/**
	 * End the post-release drain phase: stop accepting more audio for
	 * this turn and fire `_onPttEnd`. Idempotent. Safe to call when no
	 * drain is in progress.
	 */
	private _finishDrain(): void {
		if (this._pttDrainFallbackTimer) {
			consoleObservableLogger.debug('>>> Entering _finishDrain()');
			clearTimeout(this._pttDrainFallbackTimer);
			this._pttDrainFallbackTimer = undefined;
		}
		this._pttDrainTargetSamples = 0;
		consoleObservableLogger.debug(`_finishDrain(): this._pttDrainFallbackTimer → ${this._pttDrainFallbackTimer}`);
		consoleObservableLogger.debug(`_finishDrain(): this._pttDrainTargetSamples → ${this._pttDrainTargetSamples}`);
		this._pttDrainSamplesSent = 0;
		if (this._pttStreaming && !this._pttHeld) {
			this._pttStreaming = false;
			consoleObservableLogger.debug(`_finishDrain(): this._pttDrainSamplesSent → ${this._pttDrainSamplesSent}`);
			consoleObservableLogger.debug(`_finishDrain(): this._pttStreaming → ${this._pttStreaming}`);
			this._onPttEnd.fire();
		}
	}

	private _resetDiagnosticCounters(turnId: string): void {
		consoleObservableLogger.debug(`>>> Entering _resetDiagnosticCounters(turnId=${turnId})`);
		this._diagTurnId = turnId;
		this._diagPttDownTs = Date.now();
		this._diagPttUpTs = 0;
		this._diagChunksSent = 0;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagTurnId → ${this._diagTurnId}`);
		this._diagSamplesSent = 0;
		this._diagDrainFired = false;
		this._diagDrainChunks = 0;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagPttUpTs → ${this._diagPttUpTs}`);
		this._diagDrainSamples = 0;
		this._diagDrainSkippedByMute = 0;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagChunksSent → ${this._diagChunksSent}`);
		this._diagDrainSkippedBySuppression = 0;
		this._diagPostReleaseCallbacks = 0;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagSamplesSent → ${this._diagSamplesSent}`);
		this._diagPostReleaseSamples = 0;
		this._diagPostReleaseSkippedByMute = 0;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagDrainFired → ${this._diagDrainFired}`);
		this._diagPostReleaseSkippedBySuppression = 0;
		this._diagReleasedDuringAcquire = false;
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagDrainChunks → ${this._diagDrainChunks}`);
		consoleObservableLogger.debug(`_resetDiagnosticCounters(turnId=${turnId}): this._diagPttUpWithoutCapture → ${this._diagPttUpWithoutCapture}`);
		this._diagPttUpWithoutCapture = false;
	}

	private _scheduleDiagnosticFire(): void {
		if (this._diagFireTimer) {
			consoleObservableLogger.debug('>>> Entering _scheduleDiagnosticFire()');
			clearTimeout(this._diagFireTimer);
			consoleObservableLogger.debug('<<< Exiting _scheduleDiagnosticFire()');
			this._diagFireTimer = undefined;
		}
		this._diagFireTimer = setTimeout(() => {
			this._diagFireTimer = undefined;
			this._emitDiagnostic();
		}, MicCaptureService._DIAG_POST_RELEASE_WINDOW_MS);
	}

	private _flushPendingDiagnostic(): void {
		if (this._diagFireTimer) {
			consoleObservableLogger.debug('>>> Entering _flushPendingDiagnostic()');
			clearTimeout(this._diagFireTimer);
			this._diagFireTimer = undefined;
			this._emitDiagnostic();
			consoleObservableLogger.debug(`_flushPendingDiagnostic(): this._diagFireTimer → ${this._diagFireTimer}`);
		}
	}

	private _emitDiagnostic(): void {
		consoleObservableLogger.debug('>>> Entering _emitDiagnostic()');
		if (!this._diagTurnId && this._diagPttDownTs === 0) { return; }
		const msHeld = this._diagPttUpTs > 0 ? this._diagPttUpTs - this._diagPttDownTs : 0;
		this._onPttDiagnostic.fire({
			turnId: this._diagTurnId,
			msHeld,
			chunksSent: this._diagChunksSent,
			samplesSent: this._diagSamplesSent,
			drainFired: this._diagDrainFired,
			drainChunks: this._diagDrainChunks,
			drainSamples: this._diagDrainSamples,
			drainWindowMs: MicCaptureService._PTT_DRAIN_WINDOW_MS,
			drainSkippedByMute: this._diagDrainSkippedByMute,
			drainSkippedBySuppression: this._diagDrainSkippedBySuppression,
			postReleaseCallbacks: this._diagPostReleaseCallbacks,
			postReleaseSamples: this._diagPostReleaseSamples,
			postReleaseSkippedByMute: this._diagPostReleaseSkippedByMute,
			postReleaseSkippedBySuppression: this._diagPostReleaseSkippedBySuppression,
			postReleaseWindowMs: MicCaptureService._DIAG_POST_RELEASE_WINDOW_MS,
			releasedDuringAcquire: this._diagReleasedDuringAcquire,
			pttUpWithoutCapture: this._diagPttUpWithoutCapture,
		});
		consoleObservableLogger.debug('<<< Exiting _emitDiagnostic()');
	}
}

/**
 * Encode PCM Float32 samples into base64-encoded raw PCM16 (no WAV header).
 */
function encodeRawPcm16Base64(samples: Float32Array, win: Window & typeof globalThis): string {
	const buf = new ArrayBuffer(samples.length * 2);
	consoleObservableLogger.debug(`encodeRawPcm16Base64(samples=${samples},win=${win}): buf → ${buf}`);
	const view = new DataView(buf);
	consoleObservableLogger.debug(`encodeRawPcm16Base64(samples=${samples},win=${win}): view → ${view}`);
	for (let i = 0; i < samples.length; i++) {
		consoleObservableLogger.debug(`>>> Entering encodeRawPcm16Base64(samples=${samples},win=${win})`);
		const s = Math.max(-1, Math.min(1, samples[i]));
		view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
		consoleObservableLogger.debug(`encodeRawPcm16Base64(samples=${samples},win=${win}): s → ${s}`);
	}
	const bytes = new Uint8Array(buf);
	consoleObservableLogger.debug(`encodeRawPcm16Base64(samples=${samples},win=${win}): bytes → ${bytes}`);
	let binaryStr = '';
	for (let i = 0; i < bytes.length; i++) {
		binaryStr += String.fromCharCode(bytes[i]);
	}
	consoleObservableLogger.debug(`encodeRawPcm16Base64(samples=${samples},win=${win}): binaryStr → ${binaryStr}`);
	return win.btoa(binaryStr);
}

registerSingleton(IMicCaptureService, MicCaptureService, InstantiationType.Delayed);
