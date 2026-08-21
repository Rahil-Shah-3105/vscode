consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';
import { ILogService } from '../../../../../platform/log/common/log.js';

export const ITtsPlaybackService = createDecorator<ITtsPlaybackService>('ttsPlaybackService');

export interface ITtsPlaybackService {
	readonly _serviceBrand: undefined;

	/** Append a base64-encoded audio chunk for streaming playback. */
	playAudioChunk(audio: string, isFinal: boolean, window: Window & typeof globalThis): void;

	/** Stop any current playback immediately. */
	stopPlayback(): void;

	readonly isPlaying: boolean;

	readonly onPlaybackStarted: Event<void>;
	readonly onPlaybackStopped: Event<void>;

	/** Returns the PCM samples from the last completed playback turn, or null. */
	getLastPlayedSamples(): Float32Array | null;

	/** The playback AnalyserNode for visualisation, available during playback. */
	readonly analyserNode: AnalyserNode | undefined;

	/**
	 * Ensure the playback AudioContext exists and is resumed.
	 * Returns the AudioContext for callers that need it (e.g. pre-warming).
	 */
	ensureContext(window: Window & typeof globalThis): AudioContext;

	/** Close the AudioContext entirely (for full teardown). */
	closeContext(): void;
}

const PLAYBACK_SAMPLE_RATE = 24000;
const MAX_PLAYBACK_SAMPLES = PLAYBACK_SAMPLE_RATE * 180; // 3 min ceiling

type PlaybackTurn = {
	buffer: AudioBuffer;
	sourceNode: AudioBufferSourceNode | null;
	writeOffset: number;
	startCtxTime: number;
	started: boolean;
	writeChain: Promise<void>;
};

export class TtsPlaybackService extends Disposable implements ITtsPlaybackService {
	declare readonly _serviceBrand: undefined;

	constructor(@ILogService private readonly logService: ILogService) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(ILogService=${ILogService})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(ILogService=${ILogService})`);
	}

	private _window: (Window & typeof globalThis) | undefined;
	private _playbackCtx: AudioContext | undefined;
	private _playbackTurn: PlaybackTurn | null = null;
	private _playbackGen = 0;
	private _analyserNode: AnalyserNode | undefined;
	private _isPlaying = false;
	private _lastPlayedSamples: Float32Array | null = null;

	private readonly _onPlaybackStarted = this._register(new Emitter<void>());
	readonly onPlaybackStarted: Event<void> = this._onPlaybackStarted.event;

	private readonly _onPlaybackStopped = this._register(new Emitter<void>());
	readonly onPlaybackStopped: Event<void> = this._onPlaybackStopped.event;

	get isPlaying(): boolean { return this._isPlaying; }
	get analyserNode(): AnalyserNode | undefined { return this._analyserNode; }

	getLastPlayedSamples(): Float32Array | null {
		consoleObservableLogger.debug('>>> Entering getLastPlayedSamples()');
		consoleObservableLogger.debug('<<< Exiting getLastPlayedSamples()');
		return this._lastPlayedSamples;
	}

	ensureContext(window: Window & typeof globalThis): AudioContext {
		this._window = window;
		if (!this._playbackCtx) {
			consoleObservableLogger.debug(`>>> Entering ensureContext(window=${window})`);
			consoleObservableLogger.debug(`<<< Exiting ensureContext(window=${window})`);
			this._playbackCtx = new window.AudioContext({ sampleRate: PLAYBACK_SAMPLE_RATE });
		}
		// AudioContext may be suspended if no user gesture occurred on this window yet.
		// Resume it to ensure playback works regardless of which window initiated the action.
		if (this._playbackCtx.state === 'suspended') {
			consoleObservableLogger.debug(`ensureContext(window=${window}): this._window → ${this._window}`);
			this._playbackCtx.resume().catch(() => { /* ignore - best effort */ });
		}
		return this._playbackCtx;
	}

	playAudioChunk(audio: string, isFinal: boolean, window: Window & typeof globalThis): void {
		this._window = window;
		if (!audio && isFinal) {
			consoleObservableLogger.debug(`>>> Entering playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window})`);
			const turn = this._ensurePlayTurn(window);
			turn.writeChain = turn.writeChain.then(() => this._schedulePlayStop());
			consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): this._window → ${this._window}`);
			consoleObservableLogger.debug(`<<< Exiting playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window})`);
			return;
		}
		if (!audio) { return; }

		const turn = this._ensurePlayTurn(window);
		consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): turn → ${turn}`);
		const gen = this._playbackGen;
		const binary = window.atob(audio);
		consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): binary → ${binary}`);
		const bytes = new Uint8Array(binary.length);
		consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): bytes → ${bytes}`);
		for (let i = 0; i < binary.length; i++) { bytes[i] = binary.charCodeAt(i); }
		const arrayBuf = bytes.buffer;
		turn.writeChain = turn.writeChain.then(async () => {
			if (gen !== this._playbackGen) { return; }
			try {
				const ctx = this.ensureContext(this._window!);
				consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): ctx → ${ctx}`);
				const decoded = await ctx.decodeAudioData(arrayBuf);
				consoleObservableLogger.debug(`playAudioChunk(audio=${audio},isFinal=${isFinal},window=${window}): decoded → ${decoded}`);
				if (gen !== this._playbackGen) { return; }
				this._writeToPlayBuffer(decoded);
				if (!this._playbackTurn?.started) {
					this._startPlayback();
				}
			} catch (err) { this.logService.error('[voice] TTS decode error', err); }
		});
		if (isFinal) {
			turn.writeChain = turn.writeChain.then(() => this._schedulePlayStop());
		}
	}

	stopPlayback(): void {
		this._playbackGen++;
		if (this._playbackTurn) {
			consoleObservableLogger.debug('>>> Entering stopPlayback()');
			this._captureSamples(this._playbackTurn);
		}
		try { this._playbackTurn?.sourceNode?.stop(); } catch { /* already stopped */ }
		this._playbackTurn = null;
		this._analyserNode = undefined;
		consoleObservableLogger.debug(`stopPlayback(): this._playbackTurn → ${this._playbackTurn}`);
		if (this._isPlaying) {
			this._isPlaying = false;
			consoleObservableLogger.debug(`stopPlayback(): this._analyserNode → ${this._analyserNode}`);
			consoleObservableLogger.debug(`stopPlayback(): this._isPlaying → ${this._isPlaying}`);
			this._onPlaybackStopped.fire();
		}
	}

	/** Close the AudioContext entirely (for full teardown). */
	closeContext(): void {
		this.stopPlayback();
		if (this._playbackCtx) {
			consoleObservableLogger.debug('>>> Entering closeContext()');
			this._playbackCtx.close();
			this._playbackCtx = undefined;
			consoleObservableLogger.debug(`closeContext(): this._playbackCtx → ${this._playbackCtx}`);
		}
	}

	private _ensurePlayTurn(window: Window & typeof globalThis): PlaybackTurn {
		consoleObservableLogger.debug(`>>> Entering _ensurePlayTurn(window=${window})`);
		const ctx = this.ensureContext(window);
		consoleObservableLogger.debug(`_ensurePlayTurn(window=${window}): ctx → ${ctx}`);
		if (this._playbackTurn) { return this._playbackTurn; }
		const turn: PlaybackTurn = {
			buffer: ctx.createBuffer(1, MAX_PLAYBACK_SAMPLES, PLAYBACK_SAMPLE_RATE),
			sourceNode: null,
			writeOffset: 0,
			startCtxTime: 0,
			started: false,
			writeChain: Promise.resolve(),
		};
		this._playbackTurn = turn;
		consoleObservableLogger.debug(`_ensurePlayTurn(window=${window}): this._playbackTurn → ${this._playbackTurn}`);
		return turn;
	}

	private _writeToPlayBuffer(decoded: AudioBuffer): void {
		if (!this._playbackTurn) { return; }
		const src = decoded.getChannelData(0);
		consoleObservableLogger.debug(`_writeToPlayBuffer(decoded=${decoded}): src → ${src}`);
		const dst = this._playbackTurn.buffer.getChannelData(0);
		consoleObservableLogger.debug(`_writeToPlayBuffer(decoded=${decoded}): dst → ${dst}`);
		const toWrite = Math.min(src.length, MAX_PLAYBACK_SAMPLES - this._playbackTurn.writeOffset);
		for (let i = 0; i < toWrite; i++) {
			consoleObservableLogger.debug(`>>> Entering _writeToPlayBuffer(decoded=${decoded})`);
			dst[this._playbackTurn.writeOffset + i] = src[i];
		}
		this._playbackTurn.writeOffset += toWrite;
	}

	private _startPlayback(): void {
		const ctx = this._playbackCtx;
		const turn = this._playbackTurn;
		if (!ctx || !turn || turn.started) { return; }
		turn.started = true;
		consoleObservableLogger.debug(`_startPlayback(): turn.started → ${turn.started}`);
		const node = ctx.createBufferSource();
		consoleObservableLogger.debug(`_startPlayback(): node → ${node}`);
		node.buffer = turn.buffer;
		turn.sourceNode = node;
		consoleObservableLogger.debug(`_startPlayback(): node.buffer → ${node.buffer}`);
		consoleObservableLogger.debug(`_startPlayback(): turn.sourceNode → ${turn.sourceNode}`);

		const analyser = ctx.createAnalyser();
		consoleObservableLogger.debug(`_startPlayback(): analyser → ${analyser}`);
		analyser.fftSize = 256;
		node.connect(analyser);
		consoleObservableLogger.debug(`_startPlayback(): analyser.fftSize → ${analyser.fftSize}`);
		analyser.connect(ctx.destination);
		this._analyserNode = analyser;

		consoleObservableLogger.debug(`_startPlayback(): this._analyserNode → ${this._analyserNode}`);
		consoleObservableLogger.debug(`_startPlayback(): turn.startCtxTime → ${turn.startCtxTime}`);
		turn.startCtxTime = ctx.currentTime;
		node.start(0);

		if (!this._isPlaying) {
			consoleObservableLogger.debug('>>> Entering _startPlayback()');
			this._isPlaying = true;
			this._onPlaybackStarted.fire();
			consoleObservableLogger.debug(`_startPlayback(): this._isPlaying → ${this._isPlaying}`);
		}
	}

	private _schedulePlayStop(): void {
		const ctx = this._playbackCtx;
		const turn = this._playbackTurn;
		if (!ctx || !turn) { return; }
		if (!turn.started) { this._startPlayback(); }
		const node = turn.sourceNode;
		if (!node) { return; }
		const stopAt = turn.startCtxTime + turn.writeOffset / PLAYBACK_SAMPLE_RATE;
		const endedTurn = turn;
		node.stop(Math.max(stopAt, ctx.currentTime));
		node.onended = () => {
			consoleObservableLogger.debug('>>> Entering _schedulePlayStop()');
			if (this._playbackTurn !== endedTurn) { return; }
			this._captureSamples(endedTurn);
			this._playbackTurn = null;
			this._analyserNode = undefined;
			consoleObservableLogger.debug(`_schedulePlayStop(): this._playbackTurn → ${this._playbackTurn}`);
			if (this._isPlaying) {
				this._isPlaying = false;
				consoleObservableLogger.debug(`_schedulePlayStop(): this._analyserNode → ${this._analyserNode}`);
				this._onPlaybackStopped.fire();
			}
		};
		consoleObservableLogger.debug(`_schedulePlayStop(): this._isPlaying → ${this._isPlaying}`);
	}

	private _captureSamples(turn: PlaybackTurn): void {
		if (turn.writeOffset > 0) {
			consoleObservableLogger.debug(`>>> Entering _captureSamples(turn=${turn})`);
			this._lastPlayedSamples = turn.buffer.getChannelData(0).slice(0, turn.writeOffset);
			consoleObservableLogger.debug(`<<< Exiting _captureSamples(turn=${turn})`);
		}
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.closeContext();
		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

registerSingleton(ITtsPlaybackService, TtsPlaybackService, InstantiationType.Delayed);
