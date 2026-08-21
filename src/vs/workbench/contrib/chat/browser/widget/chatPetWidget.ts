/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/chatPet.css';
import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { GlobalPointerMoveMonitor } from '../../../../../base/browser/globalPointerMoveMonitor.js';
import { StandardKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
import { StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { status } from '../../../../../base/browser/ui/aria/aria.js';
import { Action, IAction, Separator } from '../../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { autorun, derived, IObservable, observableFromEvent, observableValue } from '../../../../../base/common/observable.js';
import { localize } from '../../../../../nls.js';
import { IAccessibilityService } from '../../../../../platform/accessibility/common/accessibility.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { IChatModel } from '../../common/model/chatModel.js';
import { ChatPetVariant, IChatPetService } from '../chatPetService.js';

export type ChatPetState = 'idle' | 'sleep' | 'waking' | 'typing' | 'rendering' | 'buttonPress' | 'complete' | 'love' | 'clapping' | 'jump' | 'cool' | 'yapping' | 'yappingMouthOpen' | 'sing' | 'speechless' | 'worry' | 'dizzy' | 'falling' | 'wallImpact' | 'splat' | 'onTheRun' | 'searching' | 'searchingDown';
export type ChatPetClickInteraction = Extract<ChatPetState, 'buttonPress' | 'complete' | 'love' | 'cool' | 'yapping' | 'sing' | 'speechless' | 'worry'>;

export const CHAT_PET_IDLE_SLEEP_DELAY = 20_000;
export const CHAT_PET_CONFIRMATION_ATTENTION_DURATION = 2_000;
export const CHAT_PET_ICON_TRANSFORMATION_CHANCE = 1 / 100;
export const CHAT_PET_YAPPING_CHANCE = 1 / 100;
export const CHAT_PET_WALL_IMPACT_DURATION = 48;
const TRANSIENT_STATE_DURATION = 2_000;
const COMPLETE_STATE_DURATION = 960;
const BUTTON_PRESS_STATE_DURATION = 2_850;
const SPLAT_STATE_DURATION = 520;
const LOVE_STATE_DURATION = 2_940;
const COOL_STATE_DURATION = 3_000;
const SING_STATE_DURATION = 2_880;
const SPEECHLESS_STATE_DURATION = 2_720;
const WORRY_STATE_DURATION = 2_400;
const DIZZY_STATE_DURATION = 2_200;
const WAKE_STATE_DURATION = 880;
const DIZZY_DIRECTION_CHANGE_COUNT = 8;
const DIZZY_DIRECTION_CHANGE_MAX_INTERVAL = 600;
const SEARCH_INTERVAL = 10_000;
const RESPAWN_EFFECT_DURATION = 800;
const RESPAWN_EFFECT_REDUCED_MOTION_DURATION = 400;
const DRAG_THRESHOLD = 2;
const HOP_DISTANCE = 24;
const HOP_APEX_DELAY = 300;
const HOP_REST_DELAY = 90;
const HOP_HOLD_GRACE = 350;
const HOP_IDLE_DEBOUNCE = 900;
const BLINK_MIN_DELAY = 1_400;
const BLINK_MAX_DELAY = 3_400;
const POSITION_EPSILON = 0.5;
const THROW_VELOCITY_SAMPLE_DURATION = 100;
const THROW_RELEASE_GRACE_DURATION = 80;
const THROW_MIN_VELOCITY = 650;
const THROW_MAX_VELOCITY = 2_400;
const THROW_KEYBOARD_HORIZONTAL_VELOCITY = 1_400;
const THROW_KEYBOARD_UPWARD_VELOCITY = 420;
const THROW_GRAVITY = 1_800;
const THROW_MAX_FRAME_DURATION = 32;
const THROW_MAX_DURATION = 4_000;
const THROW_WALL_RESTITUTION = 0.2;
const THROW_CEILING_RESTITUTION = 0.2;
const THROW_ROTATION_PER_PIXEL = 0.65;
const THROW_SELF_RIGHTING_START_VELOCITY = -450;
const THROW_SELF_RIGHTING_SPEED = 720;
const CHAT_PET_SOURCE_SIZE = 96;
const CHAT_PET_SLEEP_SOURCE_WIDTH = 120;
const CHAT_PET_TYPING_SOURCE_WIDTH = 168;
const CHAT_PET_BUTTON_PRESS_SOURCE_WIDTH = 160;
const CHAT_PET_SING_SOURCE_WIDTH = 164;
const CHAT_PET_SING_SOURCE_HEIGHT = 124;
const CHAT_PET_DIZZY_SOURCE_HEIGHT = 128;
const CHAT_PET_MAX_VERTICAL_OFFSET = 10;
const CHAT_PET_DEFAULT_RIGHT_INSET = 32;
const CHAT_PET_MIN_SCALE = 0.4;
const CHAT_PET_SCALE_STEP = 0.2;
const CHAT_PET_SPEECH_BUBBLE_RIGHT_OVERHANG = 20;
const CHAT_PET_SLEEP_RIGHT_OVERHANG = (CHAT_PET_SLEEP_SOURCE_WIDTH - CHAT_PET_SOURCE_SIZE) / 2;
const CHAT_PET_TYPING_RIGHT_OVERHANG = (CHAT_PET_TYPING_SOURCE_WIDTH - CHAT_PET_SOURCE_SIZE) / 2;
const CHAT_PET_BUTTON_PRESS_RIGHT_OVERHANG = (CHAT_PET_BUTTON_PRESS_SOURCE_WIDTH - CHAT_PET_SOURCE_SIZE) / 2;
const CHAT_PET_SING_RIGHT_OVERHANG = (CHAT_PET_SING_SOURCE_WIDTH - CHAT_PET_SOURCE_SIZE) / 2;

const IDLE_FRAME_DURATIONS = Array.from({ length: 50 }, () => 40);
const SLEEP_FRAME_DURATIONS = Array.from({ length: 8 }, () => 300);
const WAKE_FRAME_DURATIONS = [160, 100, 80, 90, 90, 90, 100, 170];
const TYPING_FRAME_DURATIONS = [320, 480];
const BUTTON_PRESS_FRAME_DURATIONS = [500, 300, 350, 250, 450, 1_000];
const FALLING_FRAME_DURATIONS = [120, 80, 80, 120, 80, 80];
const JUMP_FRAME_DURATIONS = [70, 80, 90, 160, 100, 100];
const SPLAT_FRAME_DURATIONS = [120, 100, 100, 200];
const RESPAWN_FRAME_DURATIONS = [120, 100, 120, 240, 100, 120];
const SPEECH_FRAME_DURATIONS = [220, 220, 220, 100, 160, 180];
const CLAPPING_FRAME_DURATIONS = [80, 40, 40, 40, 80, 40, 40, 40, 40, 80, 40, 40, 80];
const LOVE_FRAME_DURATIONS = [200, 200, 380, 100, 80, 1_980];
const COOL_FRAME_DURATIONS = [600, 120, 120, 120, 160, 80, 80, 80, 1_640];
const SING_FRAME_DURATIONS = [180, 180, 180, 180];
const SPEECHLESS_FRAME_DURATIONS = [400, 120, 1_000, 120, 1_080];
const WORRY_FRAME_DURATIONS = [600, 600];
const DIZZY_FRAME_DURATIONS = Array.from({ length: 8 }, () => 120);
const SEARCH_FRAME_DURATIONS = [500, 500, 500, 500];

interface ChatPetFixedOrientationDecoration {
	readonly frameBounds: readonly (readonly [number, number, number, number])[];
	readonly sourceFrame: number;
}

interface ChatPetSpriteSource {
	readonly url: string;
	readonly frameWidth: number;
	readonly frameHeight?: number;
	readonly fixedOrientationDecorations?: readonly ChatPetFixedOrientationDecoration[];
	readonly frameDurations: readonly number[];
	readonly iterations: number;
}

interface ChatPetSpriteSources {
	readonly animated: ChatPetSpriteSource;
	readonly reducedMotion: ChatPetSpriteSource;
}

interface ChatPetSpriteElement {
	readonly container: HTMLElement;
	readonly image: HTMLImageElement;
	readonly canvas: HTMLCanvasElement;
}

const CHAT_PET_SING_FIXED_ORIENTATION_DECORATIONS: readonly ChatPetFixedOrientationDecoration[] = [
	{
		frameBounds: [
			[16, 36, 80, 52],
			[16, 36, 80, 52],
			[16, 36, 80, 52],
			[16, 36, 80, 52],
		],
		sourceFrame: 0,
	},
	{
		frameBounds: [
			[96, 8, 160, 72],
			[96, 4, 160, 68],
			[100, 0, 164, 64],
			[92, 4, 156, 68],
		],
		sourceFrame: 0,
	},
];

interface ChatPetPointerSample {
	readonly x: number;
	readonly y: number;
	readonly time: number;
}

interface ChatPetThrowVelocity {
	readonly x: number;
	readonly y: number;
}

interface ChatPetThrowMotion extends ChatPetThrowVelocity {
	readonly left: number;
	readonly top: number;
}

type ChatPetWall = 'left' | 'right';

interface ChatPetThrowBounds {
	readonly minimumLeft: number;
	readonly maximumLeft: number;
	readonly minimumTop: number;
}

interface ChatPetThrowGeometry {
	readonly bounds: ChatPetThrowBounds;
	readonly displaySize: number;
	readonly overlayLeft: number;
	readonly overlayTop: number;
	readonly platformLeft: number;
	readonly platformRight: number;
	readonly platformTop: number;
	readonly floorTop: number;
}

interface ChatPetThrowStep extends ChatPetThrowMotion {
	readonly wall: ChatPetWall | undefined;
}

export function getChatPetBuddyName(quality: string | undefined): 'buddy-idle-stable' | 'buddy-idle-insiders' {
	consoleObservableLogger.debug(`>>> Entering getChatPetBuddyName(quality=${quality})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetBuddyName(quality=${quality})`);
	return quality === 'stable' ? 'buddy-idle-stable' : 'buddy-idle-insiders';
}

const spriteSources = new Map<ChatPetVariant, Record<ChatPetState, ChatPetSpriteSources>>();
const speechSpriteSources = new Map<ChatPetVariant, ChatPetSpriteSources>();
const respawnSpriteSources = new Map<ChatPetVariant, ChatPetSpriteSources>();

export function doesChatPetStateTrackCursor(state: ChatPetState | undefined): boolean {
	consoleObservableLogger.debug(`>>> Entering doesChatPetStateTrackCursor(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting doesChatPetStateTrackCursor(state=${state})`);
	return state !== undefined && state !== 'sleep' && state !== 'waking' && state !== 'typing' && state !== 'buttonPress' && state !== 'complete' && state !== 'jump' && state !== 'love' && state !== 'cool' && state !== 'yappingMouthOpen' && state !== 'sing' && state !== 'speechless' && state !== 'worry' && state !== 'dizzy' && state !== 'falling' && state !== 'wallImpact' && state !== 'splat' && state !== 'onTheRun' && state !== 'searching' && state !== 'searchingDown';
}

export function doesChatPetStateBlink(state: ChatPetState | undefined, frameIndex?: number): boolean {
	consoleObservableLogger.debug(`>>> Entering doesChatPetStateBlink(state=${state},frameIndex=${frameIndex})`);
	consoleObservableLogger.debug(`<<< Exiting doesChatPetStateBlink(state=${state},frameIndex=${frameIndex})`);
	return (state === 'typing' || state === 'buttonPress' || state === 'love')
		&& (state !== 'buttonPress' || frameIndex !== BUTTON_PRESS_FRAME_DURATIONS.length - 1);
}

export function getChatPetSpriteName(state: ChatPetState, quality: string | undefined): string {
	const variant = quality === 'stable' ? 'stable' : 'insiders';
	switch (state) {
		case 'love':
			return `buddy-love-${variant}`;
		case 'clapping':
			consoleObservableLogger.debug(`getChatPetSpriteName(state=${state},quality=${quality}): variant → ${variant}`);
			return `buddy-clapping-${variant}`;
		case 'cool':
			return `buddy-cool-${variant}`;
		case 'buttonPress':
			return `buddy-press-button-${variant}`;
		case 'falling':
			return `buddy-falling-${variant}`;
		case 'jump':
			return `buddy-jump-${variant}`;
		case 'dizzy':
			return `buddy-dizzy-${variant}`;
		case 'wallImpact':
			return `buddy-wall-impact-${variant}`;
		case 'splat':
			return `buddy-splat-${variant}`;
		case 'onTheRun':
		case 'searching':
		case 'searchingDown':
			return `buddy-search-${variant}`;
		case 'sleep':
			return `buddy-sleep-${variant}`;
		case 'waking':
			return `buddy-waking-${variant}`;
		case 'typing':
			return `buddy-typing-${variant}`;
		case 'rendering':
			return `buddy-rendering-${variant}`;
		case 'yappingMouthOpen':
			return `buddy-yapping-${variant}`;
		case 'sing':
		case 'speechless':
		case 'worry':
			return `buddy-${state}-${variant}`;
		default:
			consoleObservableLogger.debug(`<<< Exiting getChatPetSpriteName(state=${state},quality=${quality})`);
			return getChatPetBuddyName(quality);
	}
}

export function getChatPetFrameDurations(state: ChatPetState): readonly number[] {
	switch (state) {
		case 'sleep':
			return SLEEP_FRAME_DURATIONS;
		case 'waking':
			return WAKE_FRAME_DURATIONS;
		case 'typing':
			return TYPING_FRAME_DURATIONS;
		case 'buttonPress':
			return BUTTON_PRESS_FRAME_DURATIONS;
		case 'falling':
			return FALLING_FRAME_DURATIONS;
		case 'jump':
			return JUMP_FRAME_DURATIONS;
		case 'splat':
			return SPLAT_FRAME_DURATIONS;
		case 'rendering':
			return IDLE_FRAME_DURATIONS;
		case 'clapping':
			return CLAPPING_FRAME_DURATIONS;
		case 'love':
			return LOVE_FRAME_DURATIONS;
		case 'cool':
			return COOL_FRAME_DURATIONS;
		case 'sing':
			return SING_FRAME_DURATIONS;
		case 'speechless':
			return SPEECHLESS_FRAME_DURATIONS;
		case 'worry':
			return WORRY_FRAME_DURATIONS;
		case 'dizzy':
			return DIZZY_FRAME_DURATIONS;
		case 'searching':
			return SEARCH_FRAME_DURATIONS;
		case 'onTheRun':
		case 'wallImpact':
		case 'searchingDown':
			return [];
		case 'yappingMouthOpen':
		case 'yapping':
			return [];
		default:
			consoleObservableLogger.debug(`<<< Exiting getChatPetFrameDurations(state=${state})`);
			return IDLE_FRAME_DURATIONS;
	}
}

function createSpriteSources(name: string, state: ChatPetState, tracksCursor = true, sourceWidth?: number, sourceHeight = CHAT_PET_SOURCE_SIZE, fixedOrientationDecorations?: readonly ChatPetFixedOrientationDecoration[]): ChatPetSpriteSources {
	consoleObservableLogger.debug(`>>> Entering createSpriteSources(name=${name},state=${state},tracksCursor=${tracksCursor},sourceWidth=${sourceWidth},sourceHeight=${sourceHeight},fixedOrientationDecorations=${fixedOrientationDecorations})`);
	const root = 'vs/workbench/contrib/chat/browser/widget/media/chatPet';
	consoleObservableLogger.warn(`createSpriteSources(name=${name},state=${state},tracksCursor=${tracksCursor},sourceWidth=${sourceWidth},sourceHeight=${sourceHeight},fixedOrientationDecorations=${fixedOrientationDecorations}): root → ${root}`);
	const suffix = tracksCursor ? '-tracking-96' : `-${sourceHeight}`;
	consoleObservableLogger.debug(`createSpriteSources(name=${name},state=${state},tracksCursor=${tracksCursor},sourceWidth=${sourceWidth},sourceHeight=${sourceHeight},fixedOrientationDecorations=${fixedOrientationDecorations}): suffix → ${suffix}`);
	const frameDurations = getChatPetFrameDurations(state);
	consoleObservableLogger.debug(`createSpriteSources(name=${name},state=${state},tracksCursor=${tracksCursor},sourceWidth=${sourceWidth},sourceHeight=${sourceHeight},fixedOrientationDecorations=${fixedOrientationDecorations}): frameDurations → ${frameDurations}`);
	const frameWidth = sourceWidth ?? (state === 'typing'
		? CHAT_PET_TYPING_SOURCE_WIDTH
		: state === 'buttonPress'
			? CHAT_PET_BUTTON_PRESS_SOURCE_WIDTH
			: CHAT_PET_SOURCE_SIZE);
	const staticSource = {
		url: FileAccess.asBrowserUri(`${root}/${name}${suffix}.png`).toString(true),
		frameWidth,
		frameHeight: sourceHeight,
		fixedOrientationDecorations,
		frameDurations: [],
		iterations: 1,
	};
	consoleObservableLogger.debug(`<<< Exiting createSpriteSources(name=${name},state=${state},tracksCursor=${tracksCursor},sourceWidth=${sourceWidth},sourceHeight=${sourceHeight},fixedOrientationDecorations=${fixedOrientationDecorations})`);
	return {
		animated: frameDurations.length === 0 ? staticSource : {
			url: FileAccess.asBrowserUri(`${root}/${name}${suffix}.spritesheet.png`).toString(true),
			frameWidth,
			frameHeight: sourceHeight,
			fixedOrientationDecorations,
			frameDurations,
			iterations: state === 'waking' || state === 'buttonPress' || state === 'cool' || state === 'splat' || state === 'searching' || state === 'jump' ? 1 : Infinity,
		},
		reducedMotion: staticSource,
	};
}

export function getChatPetSpeechFrameDurations(): readonly number[] {
	consoleObservableLogger.debug('>>> Entering getChatPetSpeechFrameDurations()');
	consoleObservableLogger.debug('<<< Exiting getChatPetSpeechFrameDurations()');
	return SPEECH_FRAME_DURATIONS;
}

export function getChatPetRespawnFrameDurations(): readonly number[] {
	consoleObservableLogger.debug('>>> Entering getChatPetRespawnFrameDurations()');
	consoleObservableLogger.debug('<<< Exiting getChatPetRespawnFrameDurations()');
	return RESPAWN_FRAME_DURATIONS;
}

function getSpriteSources(variant: ChatPetVariant): Record<ChatPetState, ChatPetSpriteSources> {
	let sources = spriteSources.get(variant);
	consoleObservableLogger.debug(`getSpriteSources(variant=${variant}): sources → ${sources}`);
	if (!sources) {
		consoleObservableLogger.debug(`>>> Entering getSpriteSources(variant=${variant})`);
		const createStateSpriteSources = (state: ChatPetState) => createSpriteSources(getChatPetSpriteName(state, variant), state, doesChatPetStateTrackCursor(state));
		sources = {
			idle: createStateSpriteSources('idle'),
			sleep: createSpriteSources(getChatPetSpriteName('sleep', variant), 'sleep', false, CHAT_PET_SLEEP_SOURCE_WIDTH),
			waking: createSpriteSources(getChatPetSpriteName('waking', variant), 'waking', false, CHAT_PET_SLEEP_SOURCE_WIDTH),
			typing: createStateSpriteSources('typing'),
			rendering: createStateSpriteSources('rendering'),
			buttonPress: createStateSpriteSources('buttonPress'),
			complete: createStateSpriteSources('complete'),
			love: createStateSpriteSources('love'),
			clapping: createStateSpriteSources('clapping'),
			jump: createStateSpriteSources('jump'),
			cool: createStateSpriteSources('cool'),
			yapping: createStateSpriteSources('yapping'),
			yappingMouthOpen: createStateSpriteSources('yappingMouthOpen'),
			sing: createSpriteSources(getChatPetSpriteName('sing', variant), 'sing', false, CHAT_PET_SING_SOURCE_WIDTH, CHAT_PET_SING_SOURCE_HEIGHT, CHAT_PET_SING_FIXED_ORIENTATION_DECORATIONS),
			speechless: createStateSpriteSources('speechless'),
			worry: createStateSpriteSources('worry'),
			dizzy: createSpriteSources(getChatPetSpriteName('dizzy', variant), 'dizzy', false, undefined, CHAT_PET_DIZZY_SOURCE_HEIGHT),
			falling: createStateSpriteSources('falling'),
			wallImpact: createStateSpriteSources('wallImpact'),
			splat: createStateSpriteSources('splat'),
			onTheRun: createStateSpriteSources('onTheRun'),
			searching: createStateSpriteSources('searching'),
			searchingDown: createStateSpriteSources('searchingDown'),
		};
		consoleObservableLogger.debug(`<<< Exiting getSpriteSources(variant=${variant})`);
		spriteSources.set(variant, sources);
	}

	return sources;
}

function getSpeechSpriteSources(variant: ChatPetVariant): ChatPetSpriteSources {
	let sources = speechSpriteSources.get(variant);
	if (!sources) {
		consoleObservableLogger.debug(`>>> Entering getSpeechSpriteSources(variant=${variant})`);
		const root = 'vs/workbench/contrib/chat/browser/widget/media/chatPet';
		const name = `buddy-speech-${variant}-96`;
		consoleObservableLogger.warn(`getSpeechSpriteSources(variant=${variant}): root → ${root}`);
		sources = {
			animated: {
				url: FileAccess.asBrowserUri(`${root}/${name}.spritesheet.png`).toString(true),
				frameWidth: CHAT_PET_SOURCE_SIZE,
				frameDurations: SPEECH_FRAME_DURATIONS,
				iterations: Infinity,
			},
			reducedMotion: {
				url: FileAccess.asBrowserUri(`${root}/${name}.png`).toString(true),
				frameWidth: CHAT_PET_SOURCE_SIZE,
				frameDurations: [],
				iterations: 1,
			},
		};
		speechSpriteSources.set(variant, sources);
		consoleObservableLogger.debug(`getSpeechSpriteSources(variant=${variant}): name → ${name}`);
	}
	return sources;
}

function getRespawnSpriteSources(variant: ChatPetVariant): ChatPetSpriteSources {
	let sources = respawnSpriteSources.get(variant);
	if (!sources) {
		consoleObservableLogger.debug(`>>> Entering getRespawnSpriteSources(variant=${variant})`);
		const root = 'vs/workbench/contrib/chat/browser/widget/media/chatPet';
		const name = `buddy-respawn-${variant}-96`;
		consoleObservableLogger.warn(`getRespawnSpriteSources(variant=${variant}): root → ${root}`);
		sources = {
			animated: {
				url: FileAccess.asBrowserUri(`${root}/${name}.spritesheet.png`).toString(true),
				frameWidth: CHAT_PET_SOURCE_SIZE,
				frameDurations: RESPAWN_FRAME_DURATIONS,
				iterations: 1,
			},
			reducedMotion: {
				url: FileAccess.asBrowserUri(`${root}/${name}.png`).toString(true),
				frameWidth: CHAT_PET_SOURCE_SIZE,
				frameDurations: [],
				iterations: 1,
			},
		};
		respawnSpriteSources.set(variant, sources);
		consoleObservableLogger.debug(`getRespawnSpriteSources(variant=${variant}): name → ${name}`);
	}
	return sources;
}

function doesChatPetStateSpeak(state: ChatPetState | undefined): boolean {
	consoleObservableLogger.debug(`>>> Entering doesChatPetStateSpeak(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting doesChatPetStateSpeak(state=${state})`);
	return state === 'rendering';
}

export function isChatPetImageSource(image: Pick<HTMLImageElement, 'getAttribute'>, source: string): boolean {
	consoleObservableLogger.debug(`>>> Entering isChatPetImageSource(image=${image},source=${source})`);
	consoleObservableLogger.debug(`<<< Exiting isChatPetImageSource(image=${image},source=${source})`);
	return image.getAttribute('src') === source;
}

export function getChatPetBaseState(hasActiveRequest: boolean, needsInput: boolean, confirmationAttentionExpired: boolean, hasInput: boolean, idleExpired: boolean): ChatPetState {
	if (needsInput) {
		consoleObservableLogger.debug(`>>> Entering getChatPetBaseState(hasActiveRequest=${hasActiveRequest},needsInput=${needsInput},confirmationAttentionExpired=${confirmationAttentionExpired},hasInput=${hasInput},idleExpired=${idleExpired})`);
		consoleObservableLogger.debug(`<<< Exiting getChatPetBaseState(hasActiveRequest=${hasActiveRequest},needsInput=${needsInput},confirmationAttentionExpired=${confirmationAttentionExpired},hasInput=${hasInput},idleExpired=${idleExpired})`);
		return confirmationAttentionExpired ? 'idle' : 'clapping';
	}
	if (hasActiveRequest) {
		return 'rendering';
	}
	if (idleExpired) {
		return 'sleep';
	}
	if (hasInput) {
		return 'typing';
	}
	return 'idle';
}

export function shouldReserveChatPetSpace(enabled: boolean, isLatestFocusedWidget: boolean): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldReserveChatPetSpace(enabled=${enabled},isLatestFocusedWidget=${isLatestFocusedWidget})`);
	consoleObservableLogger.debug(`<<< Exiting shouldReserveChatPetSpace(enabled=${enabled},isLatestFocusedWidget=${isLatestFocusedWidget})`);
	return enabled && isLatestFocusedWidget;
}

export function isChatPetVisible(enabled: boolean, isLatestFocusedWidget: boolean, windowFocused = true): boolean {
	consoleObservableLogger.debug(`>>> Entering isChatPetVisible(enabled=${enabled},isLatestFocusedWidget=${isLatestFocusedWidget},windowFocused=${windowFocused})`);
	consoleObservableLogger.debug(`<<< Exiting isChatPetVisible(enabled=${enabled},isLatestFocusedWidget=${isLatestFocusedWidget},windowFocused=${windowFocused})`);
	return shouldReserveChatPetSpace(enabled, isLatestFocusedWidget) && windowFocused;
}

export function isChatPetWindowActive(applicationFocused: boolean, activeWindowId: number, targetWindowId: number): boolean {
	consoleObservableLogger.debug(`>>> Entering isChatPetWindowActive(applicationFocused=${applicationFocused},activeWindowId=${activeWindowId},targetWindowId=${targetWindowId})`);
	consoleObservableLogger.debug(`<<< Exiting isChatPetWindowActive(applicationFocused=${applicationFocused},activeWindowId=${activeWindowId},targetWindowId=${targetWindowId})`);
	return applicationFocused && activeWindowId === targetWindowId;
}

export function isChatPetKeyboardInteractionEnabled(enabled: boolean, isDead: boolean, hasPointerInteraction: boolean, isAirborne: boolean, onTheRun: boolean): boolean {
	consoleObservableLogger.debug(`>>> Entering isChatPetKeyboardInteractionEnabled(enabled=${enabled},isDead=${isDead},hasPointerInteraction=${hasPointerInteraction},isAirborne=${isAirborne},onTheRun=${onTheRun})`);
	consoleObservableLogger.debug(`<<< Exiting isChatPetKeyboardInteractionEnabled(enabled=${enabled},isDead=${isDead},hasPointerInteraction=${hasPointerInteraction},isAirborne=${isAirborne},onTheRun=${onTheRun})`);
	return enabled && !isDead && !hasPointerInteraction && !isAirborne && !onTheRun;
}

function isChatPetYapState(state: ChatPetState | undefined): boolean {
	consoleObservableLogger.debug(`>>> Entering isChatPetYapState(state=${state})`);
	consoleObservableLogger.debug(`<<< Exiting isChatPetYapState(state=${state})`);
	return state === 'yapping' || state === 'yappingMouthOpen';
}

export function getChatPetRenderedState(baseState: ChatPetState, transientState: ChatPetState | undefined, isDragging: boolean): ChatPetState {
	if (isDragging) {
		consoleObservableLogger.debug(`>>> Entering getChatPetRenderedState(baseState=${baseState},transientState=${transientState},isDragging=${isDragging})`);
		consoleObservableLogger.debug(`<<< Exiting getChatPetRenderedState(baseState=${baseState},transientState=${transientState},isDragging=${isDragging})`);
		return 'idle';
	}
	if (isChatPetYapState(transientState) && baseState !== 'idle') {
		return baseState;
	}
	return transientState ?? baseState;
}

type ChatPetAnimationFrame = { frameIndex: number; complete: true } | { frameIndex: number; complete: false; nextFrameDelay: number };

export function getChatPetAnimationFrame(frameDurations: readonly number[], elapsed: number, iterations: number, reverse = false): ChatPetAnimationFrame {
	if (frameDurations.length === 0) {
		consoleObservableLogger.debug(`>>> Entering getChatPetAnimationFrame(frameDurations=${frameDurations},elapsed=${elapsed},iterations=${iterations},reverse=${reverse})`);
		consoleObservableLogger.debug(`<<< Exiting getChatPetAnimationFrame(frameDurations=${frameDurations},elapsed=${elapsed},iterations=${iterations},reverse=${reverse})`);
		return { frameIndex: 0, complete: true };
	}

	const totalDuration = frameDurations.reduce((total, duration) => total + duration, 0);
	consoleObservableLogger.debug(`getChatPetAnimationFrame(frameDurations=${frameDurations},elapsed=${elapsed},iterations=${iterations},reverse=${reverse}): totalDuration → ${totalDuration}`);
	const lastFrameIndex = frameDurations.length - 1;
	if (elapsed >= totalDuration * iterations) {
		return { frameIndex: reverse ? 0 : lastFrameIndex, complete: true };
	}
	const iterationElapsed = Math.max(0, elapsed) % totalDuration;
	consoleObservableLogger.debug(`getChatPetAnimationFrame(frameDurations=${frameDurations},elapsed=${elapsed},iterations=${iterations},reverse=${reverse}): iterationElapsed → ${iterationElapsed}`);
	let frameEnd = 0;
	for (let animationFrameIndex = 0; animationFrameIndex < frameDurations.length; animationFrameIndex++) {
		const frameIndex = reverse ? lastFrameIndex - animationFrameIndex : animationFrameIndex;
		frameEnd += frameDurations[frameIndex];
		if (iterationElapsed < frameEnd) {
			return { frameIndex, complete: false, nextFrameDelay: frameEnd - iterationElapsed };
		}
	}
	return { frameIndex: reverse ? 0 : lastFrameIndex, complete: false, nextFrameDelay: totalDuration };
}

function getTransientStateDuration(state: ChatPetState): number {
	switch (state) {
		case 'buttonPress':
			return BUTTON_PRESS_STATE_DURATION;
		case 'complete':
			return COMPLETE_STATE_DURATION;
		case 'splat':
			return SPLAT_STATE_DURATION;
		case 'love':
			return LOVE_STATE_DURATION;
		case 'cool':
			return COOL_STATE_DURATION;
		case 'sing':
			return SING_STATE_DURATION;
		case 'speechless':
			return SPEECHLESS_STATE_DURATION;
		case 'worry':
			return WORRY_STATE_DURATION;
		case 'dizzy':
			return DIZZY_STATE_DURATION;
		case 'waking':
			return WAKE_STATE_DURATION;
		default:
			consoleObservableLogger.debug(`<<< Exiting getTransientStateDuration(state=${state})`);
			return TRANSIENT_STATE_DURATION;
	}
}

export function getChatPetClickInteraction(random: number, previousInteraction?: ChatPetClickInteraction): ChatPetClickInteraction {
	if (random < CHAT_PET_ICON_TRANSFORMATION_CHANCE) {
		consoleObservableLogger.debug(`>>> Entering getChatPetClickInteraction(random=${random},previousInteraction=${previousInteraction})`);
		return 'complete';
	}
	const yappingThreshold = CHAT_PET_ICON_TRANSFORMATION_CHANCE + CHAT_PET_YAPPING_CHANCE;
	if (random < yappingThreshold) {
		return 'yapping';
	}

	const interactions: readonly ChatPetClickInteraction[] = ['buttonPress', 'love', 'cool', 'sing', 'speechless', 'worry'];
	const availableInteractions = interactions.filter(interaction => interaction !== previousInteraction);
	consoleObservableLogger.debug(`getChatPetClickInteraction(random=${random},previousInteraction=${previousInteraction}): availableInteractions → ${availableInteractions}`);
	const normalizedRandom = (random - yappingThreshold) / (1 - yappingThreshold);
	consoleObservableLogger.debug(`getChatPetClickInteraction(random=${random},previousInteraction=${previousInteraction}): normalizedRandom → ${normalizedRandom}`);
	return availableInteractions[Math.min(Math.floor(normalizedRandom * availableInteractions.length), availableInteractions.length - 1)];
}

export function getChatPetBlinkDelay(random: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetBlinkDelay(random=${random})`);
	const normalizedRandom = Math.max(0, Math.min(1, random));
	consoleObservableLogger.debug(`getChatPetBlinkDelay(random=${random}): normalizedRandom → ${normalizedRandom}`);
	return BLINK_MIN_DELAY + Math.round(normalizedRandom * (BLINK_MAX_DELAY - BLINK_MIN_DELAY));
}

export function getChatPetGazeDirection(cursorX: number, cursorY: number, petCenterX: number, petCenterY: number): readonly [number, number] {
	const deltaX = cursorX - petCenterX;
	const deltaY = cursorY - petCenterY;
	const distance = Math.hypot(deltaX, deltaY);
	consoleObservableLogger.debug(`getChatPetGazeDirection(cursorX=${cursorX},cursorY=${cursorY},petCenterX=${petCenterX},petCenterY=${petCenterY}): distance → ${distance}`);
	if (distance === 0) {
		consoleObservableLogger.debug(`>>> Entering getChatPetGazeDirection(cursorX=${cursorX},cursorY=${cursorY},petCenterX=${petCenterX},petCenterY=${petCenterY})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetGazeDirection(cursorX=${cursorX},cursorY=${cursorY},petCenterX=${petCenterX},petCenterY=${petCenterY})`);
		return [0, 0];
	}

	return [
		Math.round(deltaX / distance),
		Math.round(deltaY / distance),
	];
}

export class ChatPetBlinkController extends Disposable {

	private readonly _blinkScheduler = this._register(new RunOnceScheduler(() => this._startBlink(), 0));
	private _enabled = false;
	private _blinking = false;

	constructor(
		private readonly onBlinkChange: (blinking: boolean) => void,
		private readonly random: () => number = Math.random,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(onBlinkChange=${onBlinkChange},random=${random})`);
	}

	setEnabled(enabled: boolean): void {
		if (this._enabled === enabled) {
			consoleObservableLogger.debug(`>>> Entering setEnabled(enabled=${enabled})`);
			consoleObservableLogger.debug(`<<< Exiting setEnabled(enabled=${enabled})`);
			return;
		}

		this._enabled = enabled;
		this._blinkScheduler.cancel();
		consoleObservableLogger.debug(`setEnabled(enabled=${enabled}): this._enabled → ${this._enabled}`);
		this._setBlinking(false);
		if (enabled) {
			this._scheduleBlink();
		}
	}

	onAnimationComplete(): void {
		if (!this._blinking) {
			consoleObservableLogger.debug('>>> Entering onAnimationComplete()');
			consoleObservableLogger.debug('<<< Exiting onAnimationComplete()');
			return;
		}

		this._setBlinking(false);
		if (this._enabled) {
			this._scheduleBlink();
		}
	}

	private _scheduleBlink(): void {
		consoleObservableLogger.debug('>>> Entering _scheduleBlink()');
		this._blinkScheduler.schedule(getChatPetBlinkDelay(this.random()));
		consoleObservableLogger.debug('<<< Exiting _scheduleBlink()');
	}

	private _startBlink(): void {
		if (this._enabled) {
			consoleObservableLogger.debug('>>> Entering _startBlink()');
			this._setBlinking(true);
			consoleObservableLogger.debug('<<< Exiting _startBlink()');
		}
	}

	private _setBlinking(blinking: boolean): void {
		if (this._blinking === blinking) {
			consoleObservableLogger.debug(`>>> Entering _setBlinking(blinking=${blinking})`);
			return;
		}
		this._blinking = blinking;
		this.onBlinkChange(blinking);
	}
}

type ChatPetFacingDirection = 'left' | 'right';

export class ChatPetFacingController {

	private _direction: ChatPetFacingDirection = 'right';
	private _tracksCursor = false;

	get direction(): ChatPetFacingDirection {
		return this._direction;
	}

	setDirection(direction: ChatPetFacingDirection): void {
		consoleObservableLogger.debug(`>>> Entering setDirection(direction=${direction})`);
		consoleObservableLogger.debug(`setDirection(direction=${direction}): this._direction → ${this._direction}`);
		this._direction = direction;
	}

	setState(state: ChatPetState, isDragging: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setState(state=${state},isDragging=${isDragging})`);
		this._tracksCursor = state === 'idle' && !isDragging;
		consoleObservableLogger.debug(`<<< Exiting setState(state=${state},isDragging=${isDragging})`);
	}

	snapToCursor(cursorX: number, petCenterX: number): ChatPetFacingDirection {
		if (cursorX < petCenterX) {
			consoleObservableLogger.debug(`>>> Entering snapToCursor(cursorX=${cursorX},petCenterX=${petCenterX})`);
			consoleObservableLogger.debug(`<<< Exiting snapToCursor(cursorX=${cursorX},petCenterX=${petCenterX})`);
			this.setDirection('left');
		} else if (cursorX > petCenterX) {
			this.setDirection('right');
		}
		return this._direction;
	}

	update(cursorX: number, petCenterX: number): ChatPetFacingDirection {
		if (this._tracksCursor) {
			consoleObservableLogger.debug(`>>> Entering update(cursorX=${cursorX},petCenterX=${petCenterX})`);
		consoleObservableLogger.debug(`<<< Exiting update(cursorX=${cursorX},petCenterX=${petCenterX})`);
			return this.snapToCursor(cursorX, petCenterX);
		}
		return this._direction;
	}
}

export class ChatPetDirectionChangeController {

	private _lastDirection: ChatPetFacingDirection | undefined;
	private _lastDirectionChangeTime: number | undefined;
	private _directionChangeCount = 0;

	constructor(
		private readonly directionChangeCount = DIZZY_DIRECTION_CHANGE_COUNT,
		private readonly maxDirectionChangeInterval = DIZZY_DIRECTION_CHANGE_MAX_INTERVAL,
	) { }

	record(direction: ChatPetFacingDirection, timestamp: number): boolean {
		if (this._lastDirection === direction) {
			consoleObservableLogger.debug(`>>> Entering record(direction=${direction},timestamp=${timestamp})`);
			consoleObservableLogger.debug(`<<< Exiting record(direction=${direction},timestamp=${timestamp})`);
			return false;
		}
		if (this._lastDirection === undefined) {
			this._lastDirection = direction;
			this._lastDirectionChangeTime = timestamp;
			consoleObservableLogger.debug(`record(direction=${direction},timestamp=${timestamp}): this._lastDirection → ${this._lastDirection}`);
			return false;
		}
		if (this._lastDirectionChangeTime !== undefined && timestamp - this._lastDirectionChangeTime > this.maxDirectionChangeInterval) {
			consoleObservableLogger.debug(`record(direction=${direction},timestamp=${timestamp}): this._lastDirectionChangeTime → ${this._lastDirectionChangeTime}`);
			this._directionChangeCount = 0;
		}

		consoleObservableLogger.debug(`record(direction=${direction},timestamp=${timestamp}): this._directionChangeCount → ${this._directionChangeCount}`);
		this._lastDirection = direction;
		this._lastDirectionChangeTime = timestamp;
		this._directionChangeCount++;
		if (this._directionChangeCount < this.directionChangeCount) {
			return false;
		}

		this.reset();
		return true;
	}

	reset(): void {
		consoleObservableLogger.debug('>>> Entering reset()');
		this._lastDirection = undefined;
		this._lastDirectionChangeTime = undefined;
		this._directionChangeCount = 0;
		consoleObservableLogger.debug(`reset(): this._directionChangeCount → ${this._directionChangeCount}`);
	}
}

export function getChatPetHorizontalPosition(left: number, minimumLeft: number, maximumLeft: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetHorizontalPosition(left=${left},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetHorizontalPosition(left=${left},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	return Math.max(minimumLeft, Math.min(Math.max(minimumLeft, maximumLeft), left));
}

export function getChatPetDefaultHorizontalPosition(minimumLeft: number, maximumLeft: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetDefaultHorizontalPosition(minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetDefaultHorizontalPosition(minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	return Math.max(minimumLeft, maximumLeft - CHAT_PET_DEFAULT_RIGHT_INSET);
}

export function getChatPetRestoredHorizontalPosition(relativePosition: number | undefined, minimumLeft: number, maximumLeft: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetRestoredHorizontalPosition(relativePosition=${relativePosition},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetRestoredHorizontalPosition(relativePosition=${relativePosition},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	return relativePosition === undefined
		? getChatPetDefaultHorizontalPosition(minimumLeft, maximumLeft)
		: getChatPetHorizontalPosition(minimumLeft + relativePosition * Math.max(0, maximumLeft - minimumLeft), minimumLeft, maximumLeft);
}

export function getChatPetRelativeHorizontalPosition(left: number, minimumLeft: number, maximumLeft: number): number | undefined {
	const horizontalRange = maximumLeft - minimumLeft;
	if (horizontalRange <= 0) {
		consoleObservableLogger.debug(`>>> Entering getChatPetRelativeHorizontalPosition(left=${left},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetRelativeHorizontalPosition(left=${left},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft})`);
		return undefined;
	}
	return Math.max(0, Math.min(1, (left - minimumLeft) / horizontalRange));
}

export function getChatPetScale(scale: number, delta: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetScale(scale=${scale},delta=${delta})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetScale(scale=${scale},delta=${delta})`);
	return Math.max(CHAT_PET_MIN_SCALE, Math.round((scale + delta) * 10) / 10);
}

export function getChatPetDragPosition(left: number, top: number, minimumLeft: number, maximumLeft: number, minimumTop: number, maximumTop: number): readonly [number, number] {
	consoleObservableLogger.debug(`>>> Entering getChatPetDragPosition(left=${left},top=${top},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft},minimumTop=${minimumTop},maximumTop=${maximumTop})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetDragPosition(left=${left},top=${top},minimumLeft=${minimumLeft},maximumLeft=${maximumLeft},minimumTop=${minimumTop},maximumTop=${maximumTop})`);
	return [
		getChatPetHorizontalPosition(left, minimumLeft, maximumLeft),
		Math.max(minimumTop, Math.min(Math.max(minimumTop, maximumTop), top)),
	];
}

export function getChatPetThrowVelocity(samples: readonly ChatPetPointerSample[], releaseTime: number): ChatPetThrowVelocity | undefined {
	if (samples.length < 2) {
		consoleObservableLogger.debug(`>>> Entering getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime})`);
		consoleObservableLogger.debug(`<<< Exiting getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime})`);
		return undefined;
	}

	const latest = samples[samples.length - 1];
	if (releaseTime - latest.time > THROW_RELEASE_GRACE_DURATION) {
		return undefined;
	}

	let first = latest;
	consoleObservableLogger.debug(`getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime}): first → ${first}`);
	for (let index = samples.length - 2; index >= 0; index--) {
		const sample = samples[index];
		if (latest.time - sample.time > THROW_VELOCITY_SAMPLE_DURATION) {
			break;
		}
		first = sample;
	}

	const elapsed = Math.max(16, latest.time - first.time);
	consoleObservableLogger.debug(`getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime}): elapsed → ${elapsed}`);
	const velocityX = (latest.x - first.x) / elapsed * 1_000;
	consoleObservableLogger.debug(`getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime}): velocityX → ${velocityX}`);
	const velocityY = (latest.y - first.y) / elapsed * 1_000;
	consoleObservableLogger.debug(`getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime}): velocityY → ${velocityY}`);
	const speed = Math.hypot(velocityX, velocityY);
	consoleObservableLogger.debug(`getChatPetThrowVelocity(samples=${samples},releaseTime=${releaseTime}): speed → ${speed}`);
	if (speed < THROW_MIN_VELOCITY) {
		return undefined;
	}

	const velocityScale = Math.min(1, THROW_MAX_VELOCITY / speed);
	return {
		x: velocityX * velocityScale,
		y: velocityY * velocityScale,
	};
}

export function getChatPetWallReboundVelocity(velocity: ChatPetThrowVelocity): ChatPetThrowVelocity {
	consoleObservableLogger.debug(`>>> Entering getChatPetWallReboundVelocity(velocity=${velocity})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetWallReboundVelocity(velocity=${velocity})`);
	return {
		x: -velocity.x * THROW_WALL_RESTITUTION,
		y: velocity.y,
	};
}

export function getChatPetThrowRotation(rotation: number, horizontalDistance: number, verticalVelocity: number, elapsed: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetThrowRotation(rotation=${rotation},horizontalDistance=${horizontalDistance},verticalVelocity=${verticalVelocity},elapsed=${elapsed})`);
	const selfRightingProgress = Math.max(0, Math.min(1, (verticalVelocity - THROW_SELF_RIGHTING_START_VELOCITY) / -THROW_SELF_RIGHTING_START_VELOCITY));
	consoleObservableLogger.debug(`getChatPetThrowRotation(rotation=${rotation},horizontalDistance=${horizontalDistance},verticalVelocity=${verticalVelocity},elapsed=${elapsed}): selfRightingProgress → ${selfRightingProgress}`);
	const nextRotation = rotation + horizontalDistance * THROW_ROTATION_PER_PIXEL * (1 - selfRightingProgress);
	consoleObservableLogger.debug(`getChatPetThrowRotation(rotation=${rotation},horizontalDistance=${horizontalDistance},verticalVelocity=${verticalVelocity},elapsed=${elapsed}): nextRotation → ${nextRotation}`);
	const uprightRotation = horizontalDistance > 0
		? Math.ceil(nextRotation / 360) * 360
		: horizontalDistance < 0
			? Math.floor(nextRotation / 360) * 360
			: Math.round(nextRotation / 360) * 360;
	const rotationDelta = uprightRotation - nextRotation;
	const maximumCorrection = THROW_SELF_RIGHTING_SPEED * Math.max(0, elapsed) / 1_000 * selfRightingProgress;
	consoleObservableLogger.debug(`getChatPetThrowRotation(rotation=${rotation},horizontalDistance=${horizontalDistance},verticalVelocity=${verticalVelocity},elapsed=${elapsed}): maximumCorrection → ${maximumCorrection}`);
	return Math.abs(rotationDelta) <= maximumCorrection
		? uprightRotation
		: nextRotation + Math.sign(rotationDelta) * maximumCorrection;
}

export function advanceChatPetThrow(motion: ChatPetThrowMotion, elapsed: number, bounds: ChatPetThrowBounds): ChatPetThrowStep {
	const duration = Math.max(0, elapsed) / 1_000;
	consoleObservableLogger.debug(`advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds}): duration → ${duration}`);
	const projectedLeft = motion.left + motion.x * duration;
	const hasHorizontalRange = bounds.maximumLeft > bounds.minimumLeft;
	let wall: ChatPetWall | undefined;
	let motionDuration = duration;
	let left = hasHorizontalRange ? projectedLeft : bounds.minimumLeft;
	consoleObservableLogger.debug(`advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds}): left → ${left}`);

	if (hasHorizontalRange && projectedLeft < bounds.minimumLeft) {
		consoleObservableLogger.debug(`>>> Entering advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds})`);
		wall = 'left';
		motionDuration *= (bounds.minimumLeft - motion.left) / (projectedLeft - motion.left);
		consoleObservableLogger.debug(`<<< Exiting advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds})`);
		left = bounds.minimumLeft;
	} else if (hasHorizontalRange && projectedLeft > bounds.maximumLeft) {
		wall = 'right';
		motionDuration *= (bounds.maximumLeft - motion.left) / (projectedLeft - motion.left);
		left = bounds.maximumLeft;
	}

	let top = motion.top + motion.y * motionDuration + THROW_GRAVITY * motionDuration * motionDuration / 2;
	consoleObservableLogger.debug(`advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds}): top → ${top}`);
	let velocityY = motion.y + THROW_GRAVITY * motionDuration;
	consoleObservableLogger.debug(`advanceChatPetThrow(motion=${motion},elapsed=${elapsed},bounds=${bounds}): velocityY → ${velocityY}`);
	if (top < bounds.minimumTop) {
		top = bounds.minimumTop;
		velocityY = Math.abs(velocityY) * THROW_CEILING_RESTITUTION;
	}

	return {
		left,
		top,
		x: hasHorizontalRange ? motion.x : 0,
		y: velocityY,
		wall,
	};
}

export function shouldSettleChatPetThrow(startTime: number, currentTime: number, top: number, verticalVelocity: number, floorTop: number): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldSettleChatPetThrow(startTime=${startTime},currentTime=${currentTime},top=${top},verticalVelocity=${verticalVelocity},floorTop=${floorTop})`);
	consoleObservableLogger.debug(`<<< Exiting shouldSettleChatPetThrow(startTime=${startTime},currentTime=${currentTime},top=${top},verticalVelocity=${verticalVelocity},floorTop=${floorTop})`);
	return currentTime - startTime >= THROW_MAX_DURATION || (top > floorTop && verticalVelocity >= 0);
}

export function getChatPetFallTarget(petLeft: number, petTop: number, petWidth: number, petHeight: number, platformLeft: number, platformRight: number, platformTop: number, floorBottom: number): { readonly top: number; readonly landsOnPlatform: boolean } {
	consoleObservableLogger.debug(`>>> Entering getChatPetFallTarget(petLeft=${petLeft},petTop=${petTop},petWidth=${petWidth},petHeight=${petHeight},platformLeft=${platformLeft},platformRight=${platformRight},platformTop=${platformTop},floorBottom=${floorBottom})`);
	const petCenter = petLeft + petWidth / 2;
	const landsOnPlatform = petCenter >= platformLeft && petCenter <= platformRight && petTop + petHeight <= platformTop;
	consoleObservableLogger.debug(`<<< Exiting getChatPetFallTarget(petLeft=${petLeft},petTop=${petTop},petWidth=${petWidth},petHeight=${petHeight},platformLeft=${platformLeft},platformRight=${platformRight},platformTop=${platformTop},floorBottom=${floorBottom})`);
	return {
		top: landsOnPlatform ? platformTop - petHeight : floorBottom - petHeight,
		landsOnPlatform,
	};
}

export function getChatPetThrowLanding(previousLeft: number, previousTop: number, left: number, top: number, petWidth: number, petHeight: number, platformLeft: number, platformRight: number, platformTop: number, floorTop: number): { readonly left: number; readonly top: number; readonly landsOnPlatform: boolean } | undefined {
	if (top <= previousTop) {
		consoleObservableLogger.debug(`>>> Entering getChatPetThrowLanding(previousLeft=${previousLeft},previousTop=${previousTop},left=${left},top=${top},petWidth=${petWidth},petHeight=${petHeight},platformLeft=${platformLeft},platformRight=${platformRight},platformTop=${platformTop},floorTop=${floorTop})`);
		consoleObservableLogger.debug(`<<< Exiting getChatPetThrowLanding(previousLeft=${previousLeft},previousTop=${previousTop},left=${left},top=${top},petWidth=${petWidth},petHeight=${petHeight},platformLeft=${platformLeft},platformRight=${platformRight},platformTop=${platformTop},floorTop=${floorTop})`);
		return undefined;
	}

	const getLeftAtTop = (targetTop: number) => previousLeft + (left - previousLeft) * (targetTop - previousTop) / (top - previousTop);
	const platformLandingTop = platformTop - petHeight;
	if (previousTop <= platformLandingTop && top >= platformLandingTop) {
		const landingLeft = getLeftAtTop(platformLandingTop);
		consoleObservableLogger.debug(`getChatPetThrowLanding(previousLeft=${previousLeft},previousTop=${previousTop},left=${left},top=${top},petWidth=${petWidth},petHeight=${petHeight},platformLeft=${platformLeft},platformRight=${platformRight},platformTop=${platformTop},floorTop=${floorTop}): landingLeft → ${landingLeft}`);
		const petCenter = landingLeft + petWidth / 2;
		if (petCenter >= platformLeft && petCenter <= platformRight) {
			return { left: landingLeft, top: platformLandingTop, landsOnPlatform: true };
		}
	}

	if (previousTop <= floorTop && top >= floorTop) {
		return { left: getLeftAtTop(floorTop), top: floorTop, landsOnPlatform: false };
	}
	return undefined;
}

export function getChatPetFallDuration(distance: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetFallDuration(distance=${distance})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetFallDuration(distance=${distance})`);
	return Math.max(180, Math.min(700, Math.sqrt(Math.abs(distance)) * 20));
}

export function getChatPetVerticalOffset(hostTop: number, inputTop: number): number {
	consoleObservableLogger.debug(`>>> Entering getChatPetVerticalOffset(hostTop=${hostTop},inputTop=${inputTop})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetVerticalOffset(hostTop=${hostTop},inputTop=${inputTop})`);
	return Math.max(0, Math.min(CHAT_PET_MAX_VERTICAL_OFFSET, inputTop - hostTop));
}

export function getChatPetPlatformTop(hostTop: number, inputTop: number, substantiveSurfaceTop?: number): number {
	if (substantiveSurfaceTop !== undefined && substantiveSurfaceTop >= hostTop && substantiveSurfaceTop <= inputTop) {
		consoleObservableLogger.debug(`>>> Entering getChatPetPlatformTop(hostTop=${hostTop},inputTop=${inputTop},substantiveSurfaceTop=${substantiveSurfaceTop})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetPlatformTop(hostTop=${hostTop},inputTop=${inputTop},substantiveSurfaceTop=${substantiveSurfaceTop})`);
		return substantiveSurfaceTop;
	}
	return hostTop + getChatPetVerticalOffset(hostTop, inputTop);
}

export function shouldPlaceChatPetSpeechBubbleLeft(state: ChatPetState | undefined, buttonRight: number, inputRight: number, scale = 1): boolean {
	consoleObservableLogger.debug(`>>> Entering shouldPlaceChatPetSpeechBubbleLeft(state=${state},buttonRight=${buttonRight},inputRight=${inputRight},scale=${scale})`);
	consoleObservableLogger.debug(`<<< Exiting shouldPlaceChatPetSpeechBubbleLeft(state=${state},buttonRight=${buttonRight},inputRight=${inputRight},scale=${scale})`);
	return state === 'rendering' && buttonRight + CHAT_PET_SPEECH_BUBBLE_RIGHT_OVERHANG * scale > inputRight;
}

export function getChatPetWideSpriteHorizontalOffset(state: ChatPetState | undefined, facingDirection: ChatPetFacingDirection, buttonLeft: number, buttonRight: number, inputLeft: number, inputRight: number, scale = 1): number {
	const overhang = state === 'sleep' || state === 'waking'
		? CHAT_PET_SLEEP_RIGHT_OVERHANG
		: state === 'typing'
			? CHAT_PET_TYPING_RIGHT_OVERHANG
			: state === 'buttonPress'
				? CHAT_PET_BUTTON_PRESS_RIGHT_OVERHANG
				: state === 'sing'
					? CHAT_PET_SING_RIGHT_OVERHANG
					: 0;
	if (overhang === 0) {
		consoleObservableLogger.debug(`>>> Entering getChatPetWideSpriteHorizontalOffset(state=${state},facingDirection=${facingDirection},buttonLeft=${buttonLeft},buttonRight=${buttonRight},inputLeft=${inputLeft},inputRight=${inputRight},scale=${scale})`);
	consoleObservableLogger.debug(`<<< Exiting getChatPetWideSpriteHorizontalOffset(state=${state},facingDirection=${facingDirection},buttonLeft=${buttonLeft},buttonRight=${buttonRight},inputLeft=${inputLeft},inputRight=${inputRight},scale=${scale})`);
		return 0;
	}
	return facingDirection === 'left'
		? Math.max(0, overhang - (buttonLeft - inputLeft) / scale)
		: Math.min(0, (inputRight - buttonRight) / scale - overhang);
}

export class ChatPetHopController extends Disposable {

	private readonly _stepScheduler = this._register(new RunOnceScheduler(() => this._applyStep(), HOP_APEX_DELAY));
	private readonly _restScheduler = this._register(new RunOnceScheduler(() => this._beginHop(), HOP_REST_DELAY));
	private _direction = 0;
	private _heldUntil = 0;
	private _active = false;

	constructor(private readonly callbacks: {
		readonly onDirectionChange: (direction: number) => void;
		readonly onMove: (delta: number) => void;
		readonly onStart: () => void;
		readonly onReducedMotionStart: () => void;
		readonly onRequest: () => void;
	}) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(callbacks=${callbacks})`);
	}

	request(direction: number, motionReduced: boolean): void {
		this._direction = direction;
		this.callbacks.onDirectionChange(direction);
		this.callbacks.onRequest();
		consoleObservableLogger.debug(`request(direction=${direction},motionReduced=${motionReduced}): this._direction → ${this._direction}`);
		if (motionReduced) {
			consoleObservableLogger.debug(`>>> Entering request(direction=${direction},motionReduced=${motionReduced})`);
			this.cancel();
			this.callbacks.onMove(direction * HOP_DISTANCE);
			this.callbacks.onReducedMotionStart();
			consoleObservableLogger.debug(`<<< Exiting request(direction=${direction},motionReduced=${motionReduced})`);
			return;
		}
		this._heldUntil = Date.now() + HOP_HOLD_GRACE;
		if (!this._active) {
			this._beginHop();
		}
	}

	cancel(): void {
		consoleObservableLogger.debug('>>> Entering cancel()');
		this._active = false;
		this._direction = 0;
		this._heldUntil = 0;
		consoleObservableLogger.debug(`cancel(): this._active → ${this._active}`);
		this._stepScheduler.cancel();
		this._restScheduler.cancel();
		consoleObservableLogger.debug(`cancel(): this._direction → ${this._direction}`);
	}

	onAnimationComplete(): void {
		if (!this._active) {
			return;
		}
		if (Date.now() < this._heldUntil) {
			this._restScheduler.schedule();
		} else {
			this._active = false;
			consoleObservableLogger.debug(`onAnimationComplete(): this._active → ${this._active}`);
		}
	}

	private _beginHop(): void {
		consoleObservableLogger.debug('>>> Entering _beginHop()');
		this._active = true;
		this.callbacks.onStart();
		this._stepScheduler.schedule();
		consoleObservableLogger.debug(`_beginHop(): this._active → ${this._active}`);
	}

	private _applyStep(): void {
		if (!this._active || this._direction === 0) {
			consoleObservableLogger.debug('>>> Entering _applyStep()');
			consoleObservableLogger.debug('<<< Exiting _applyStep()');
			return;
		}
		this.callbacks.onMove(this._direction * HOP_DISTANCE);
	}
}

export class ChatPetWidget extends Disposable {

	private readonly _overlay: HTMLElement;
	private readonly _button: Button;
	private readonly _visual: HTMLElement;
	private readonly _respawnEffect: ChatPetSpriteElement;
	private readonly _sprites: readonly ChatPetSpriteElement[];
	private readonly _speechBubble: ChatPetSpriteElement;
	private readonly _eyes: HTMLElement;
	private readonly _pupils: HTMLElement[] = [];
	private readonly _blinkController: ChatPetBlinkController;
	private readonly _facingController = new ChatPetFacingController();
	private readonly _directionChangeController = new ChatPetDirectionChangeController();
	private readonly _gazeScheduler: dom.AnimationFrameScheduler;
	private readonly _dragMonitor = this._register(new GlobalPointerMoveMonitor());
	private readonly _idleExpired = observableValue(this, false);
	private readonly _confirmationAttentionExpired = observableValue(this, false);
	private readonly _transientState = observableValue<ChatPetState | undefined>(this, undefined);
	private readonly _isDragging = observableValue(this, false);
	private readonly _isDead = observableValue(this, false);
	private readonly _idleScheduler = this._register(new RunOnceScheduler(() => this._idleExpired.set(true, undefined), CHAT_PET_IDLE_SLEEP_DELAY));
	private readonly _confirmationAttentionScheduler = this._register(new RunOnceScheduler(() => this._confirmationAttentionExpired.set(true, undefined), CHAT_PET_CONFIRMATION_ATTENTION_DURATION));
	private readonly _transientScheduler = this._register(new RunOnceScheduler(() => this._transientState.set(undefined, undefined), TRANSIENT_STATE_DURATION));
	private readonly _searchScheduler: RunOnceScheduler;
	private readonly _clickSuppressionScheduler = this._register(new RunOnceScheduler(() => this._suppressNextPointerClick = false, 0));
	private readonly _spriteAnimation = this._register(new MutableDisposable());
	private readonly _speechAnimation = this._register(new MutableDisposable());
	private readonly _respawnAnimation = this._register(new MutableDisposable());
	private readonly _throwAnimation = this._register(new MutableDisposable());
	private readonly _respawnEffectScheduler = this._register(new RunOnceScheduler(() => this._showRespawnEffect(), RESPAWN_EFFECT_DURATION));
	private readonly _respawnFallScheduler = this._register(new RunOnceScheduler(() => this._beginRespawnFall(), RESPAWN_EFFECT_DURATION));
	private readonly _hopController = this._register(new ChatPetHopController({
		onDirectionChange: direction => this._button.element.dataset.hopDirection = direction < 0 ? 'left' : 'right',
		onMove: delta => this._setHorizontalPosition(this._getCurrentLeft() + delta),
		onStart: () => {
			if (this._transientState.get() === 'jump') {
				this._renderState('jump', true);
			} else {
				this._transientState.set('jump', undefined);
			}
		},
		onReducedMotionStart: () => this._transientState.set('jump', undefined),
		onRequest: () => this._transientScheduler.schedule(HOP_IDLE_DEBOUNCE),
	}));
	private readonly _contextMenuActions = this._register(new MutableDisposable<DisposableStore>());
	private _cursorPosition: readonly [number, number] | undefined;
	private _activeSprite: ChatPetSpriteElement | undefined;
	private _pendingSprite: ChatPetSpriteElement | undefined;
	private _pendingSource: ChatPetSpriteSource | undefined;
	private _pendingState: ChatPetState | undefined;
	private _renderedState: ChatPetState | undefined;
	private _motionReduced = false;
	private _enabled = false;
	private _busy = false;
	private _enablementInitialized = false;
	private _positionInitialized = false;
	private _hasCustomPosition = false;
	private _suppressNextPointerClick = false;
	private _contextMenuVisible = false;
	private _lastClickInteraction: ChatPetClickInteraction | undefined;
	private _fallLandsOnPlatform = false;
	private _throwWallImpact: ChatPetWall | undefined;
	private _throwGeometryDirty = false;
	private _deathPosition: readonly [number, number] | undefined;
	private _respawnPhase: 'none' | 'despawning' | 'respawning' | 'falling' = 'none';
	private _respawnPosition: readonly [number, number] | undefined;
	private _platformTopProvider: (() => number | undefined) | undefined;
	private readonly _resizeObserver: dom.DisposableResizeObserver;
	private _variant: ChatPetVariant;
	private _scale = 1;

	constructor(
		private readonly parent: HTMLElement,
		private readonly dragBounds: HTMLElement,
		private readonly movementBounds: HTMLElement,
		model: IObservable<IChatModel | undefined>,
		hasInput: IObservable<boolean>,
		isLatestFocusedWidget: IObservable<boolean>,
		inputChanged: (listener: () => void) => IDisposable,
		@IChatPetService private readonly chatPetService: IChatPetService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IHostService private readonly hostService: IHostService,
	) {
		super();

		this._variant = this.chatPetService.variant.get();
		this._searchScheduler = this._register(new RunOnceScheduler(() => this._trySearch(), SEARCH_INTERVAL));
		this.parent.classList.add('chat-pet-host');
		this._overlay = dom.$('.chat-pet-overlay');
		this.parent.prepend(this._overlay);
		this._register(toDisposable(() => this._overlay.remove()));
		this._button = this._register(new Button(this._overlay, {
			ariaLabel: this._getAriaLabel(false),
		}));
		this._button.element.classList.add('chat-pet-button');
		this._button.element.dataset.facing = this._facingController.direction;
		this._visual = dom.append(this._button.element, dom.$('.chat-pet-visual'));
		const respawnEffectCanvas = dom.append(this._overlay, dom.$('canvas.chat-pet-canvas.chat-pet-respawn-effect.hidden')) as HTMLCanvasElement;
		respawnEffectCanvas.width = CHAT_PET_SOURCE_SIZE;
		respawnEffectCanvas.height = CHAT_PET_SOURCE_SIZE;
		respawnEffectCanvas.setAttribute('aria-hidden', 'true');
		const respawnEffectImage = dom.append(this._overlay, dom.$('img.chat-pet-spritesheet')) as HTMLImageElement;
		respawnEffectImage.alt = '';
		respawnEffectImage.setAttribute('aria-hidden', 'true');
		this._respawnEffect = { container: respawnEffectCanvas, image: respawnEffectImage, canvas: respawnEffectCanvas };
		this._register(dom.addDisposableListener(respawnEffectImage, 'load', () => this._startRespawnEffectAnimation()));
		this._resizeObserver = this._register(new dom.DisposableResizeObserver('ChatPetWidget.dragBounds', () => {
			if (!this._enabled || this._getHorizontalBounds() === undefined) {
				return;
			}
			if (!this._positionInitialized) {
				this._updateVerticalPosition();
				this._restoreHorizontalPosition();
				return;
			}
			this._updateSpeechBubblePosition();
			const isAirborne = this._isAirborne();
			if (this._isDead.get()) {
				this._updateRespawnEffectPosition();
			} else if (isAirborne) {
				if (this._button.element.classList.contains('throwing')) {
					this._throwGeometryDirty = true;
				}
				return;
			} else if (this._fallLandsOnPlatform && !this._isDragging.get()) {
				if (this._hasCustomPosition) {
					this._setPlatformPosition(this._getCurrentLeft());
				} else {
					this._setDefaultPlatformPosition();
				}
			} else {
				this._updateVerticalPosition();
				if (this._hasCustomPosition && !this._isDragging.get()) {
					this._setHorizontalPosition(this._getCurrentLeft());
				} else if (!this._isDragging.get()) {
					this._setDefaultHorizontalPosition();
				}
			}
		}, dom.getWindow(this._button.element)));
		this._register(this._resizeObserver.observe(this.dragBounds));
		this._register(this._resizeObserver.observe(this.movementBounds));
		this._register(this._resizeObserver.observe(this.parent));
		if (this._getHorizontalBounds() !== undefined) {
			this._updateVerticalPosition();
			this._restoreHorizontalPosition();
			this._updateSpeechBubblePosition();
		}
		this._sprites = [0, 1].map(() => {
			const container = dom.append(this._visual, dom.$('.chat-pet-sprite.hidden'));
			const canvas = dom.append(container, dom.$('canvas.chat-pet-canvas')) as HTMLCanvasElement;
			canvas.width = CHAT_PET_SOURCE_SIZE;
			canvas.height = CHAT_PET_SOURCE_SIZE;
			canvas.setAttribute('aria-hidden', 'true');
			const image = dom.append(container, dom.$('img.chat-pet-spritesheet')) as HTMLImageElement;
			image.alt = '';
			image.setAttribute('aria-hidden', 'true');
			const sprite = { container, image, canvas };
			this._register(dom.addDisposableListener(image, 'load', () => this._onImageLoad(sprite)));
			return sprite;
		});
		this._eyes = dom.append(this._visual, dom.$('.chat-pet-eyes'));
		this._eyes.setAttribute('aria-hidden', 'true');
		for (const side of ['left', 'right']) {
			const eye = dom.append(this._eyes, dom.$(`.chat-pet-eye.${side}`));
			this._pupils.push(dom.append(eye, dom.$('.chat-pet-pupil')));
		}
		this._blinkController = this._register(new ChatPetBlinkController(blinking => this._eyes.classList.toggle('blink', blinking)));
		const targetDocument = dom.getWindow(this._button.element).document;
		this._register(dom.addDisposableListener(targetDocument, 'visibilitychange', () => this._updateEyes(this._renderedState)));
		const speechBubbleContainer = dom.append(this._visual, dom.$('.chat-pet-speech-bubble.hidden'));
		const speechBubbleCanvas = dom.append(speechBubbleContainer, dom.$('canvas.chat-pet-canvas.chat-pet-speech-canvas')) as HTMLCanvasElement;
		speechBubbleCanvas.width = CHAT_PET_SOURCE_SIZE;
		speechBubbleCanvas.height = CHAT_PET_SOURCE_SIZE;
		speechBubbleCanvas.setAttribute('aria-hidden', 'true');
		const speechBubbleImage = dom.append(speechBubbleContainer, dom.$('img.chat-pet-spritesheet')) as HTMLImageElement;
		speechBubbleImage.alt = '';
		speechBubbleImage.setAttribute('aria-hidden', 'true');
		this._speechBubble = { container: speechBubbleContainer, image: speechBubbleImage, canvas: speechBubbleCanvas };
		this._register(dom.addDisposableListener(speechBubbleImage, 'load', () => this._updateSpeechBubble(this._renderedState, true)));
		this._gazeScheduler = this._register(new dom.AnimationFrameScheduler(this._button.element, () => this._updateGaze()));
		this._register(dom.addDisposableListener(dom.getWindow(this._button.element).document, dom.EventType.POINTER_MOVE, (event: PointerEvent) => {
			this._cursorPosition = [event.clientX, event.clientY];
			if (this._enabled && doesChatPetStateTrackCursor(this._renderedState)) {
				this._gazeScheduler.schedule();
			}
		}));
		const onAnimationComplete = (event: AnimationEvent) => {
			if (event.animationName === 'chat-pet-enter') {
				this._button.element.classList.remove('entering');
			} else if (event.animationName === 'chat-pet-exit' && !this._enabled) {
				this._finishDisable();
			} else if (event.animationName === 'chat-pet-yapping-fall' && !this._isDragging.get() && event.target === this._activeSprite?.container && this._button.element.dataset.state === 'yapping') {
				this._transientState.set('yappingMouthOpen', undefined);
			} else if (event.animationName === 'chat-pet-search-down' && this._button.element.dataset.state === 'searchingDown') {
				this._transientState.set(undefined, undefined);
			} else if ((event.animationName === 'chat-pet-eye-blink' || event.animationName === 'chat-pet-tall-eye-blink') && event.target === this._pupils[0]) {
				this._blinkController.onAnimationComplete();
			}
		};
		this._register(dom.addDisposableListener(this._button.element, dom.EventType.ANIMATION_END, onAnimationComplete));
		this._register(dom.addDisposableListener(this._button.element, 'animationcancel', onAnimationComplete));
		const onTransitionComplete = (event: TransitionEvent) => {
			consoleObservableLogger.debug(`>>> Entering onTransitionComplete(event=${event})`);
			if (event.propertyName === 'top' && this._button.element.classList.contains('falling')) {
				this._finishFall();
				consoleObservableLogger.debug(`<<< Exiting onTransitionComplete(event=${event})`);
			}
		};
		this._register(dom.addDisposableListener(this._button.element, 'transitionend', onTransitionComplete));
		this._register(dom.addDisposableListener(this._button.element, 'transitioncancel', onTransitionComplete));
		this._register(dom.addDisposableListener(this._button.element, dom.EventType.POINTER_DOWN, event => this._startDrag(event)));
		this._register(dom.addDisposableListener(this._button.element, dom.EventType.KEY_DOWN, event => this._onKeyDown(event)));
		this._register(dom.addDisposableListener(this._button.element, dom.EventType.CONTEXT_MENU, event => {
			if (!this._enabled) {
				return;
			}
			dom.EventHelper.stop(event, true);
			this._showContextMenu(event);
		}));
		this._register(inputChanged(() => {
			if (this._enabled && !this.chatPetService.onTheRun.get()) {
				this._wake();
			}
		}));

		this._register(this._button.onDidClick(e => {
			dom.EventHelper.stop(e, true);
			if (this._contextMenuVisible) {
				return;
			}

			if (this._suppressNextPointerClick && e.type !== dom.EventType.KEY_DOWN) {
				this._suppressNextPointerClick = false;
				this._clickSuppressionScheduler.cancel();
				return;
			}
			if (this.chatPetService.onTheRun.get()) {
				this._transientState.set(undefined, undefined);
				this.chatPetService.setOnTheRun(false);
				return;
			}
			const wasSleeping = this._idleExpired.get() || this._renderedState === 'sleep';
			if (wasSleeping) {
				this._wake();
			}
			if (wasSleeping || this._transientState.get() === 'waking') {
				status(localize('chatPet.wokeUp', "The VS Code pet woke up"));
				return;
			}
			const interaction = getChatPetClickInteraction(Math.random(), this._lastClickInteraction);
			this._lastClickInteraction = interaction;
			this._showTransientState(interaction);
			switch (interaction) {
				case 'buttonPress':
					status(localize('chatPet.pressedButton', "The VS Code pet pressed its button"));
					break;
				case 'complete':
					status(localize('chatPet.spun', "The VS Code pet did a rare spin"));
					break;
				case 'love':
					status(localize('chatPet.loved', "The VS Code pet feels loved"));
					break;
				case 'cool':
					status(localize('chatPet.cool', "The VS Code pet put on sunglasses"));
					break;
				case 'yapping':
					status(localize('chatPet.yapping', "The VS Code pet is yapping"));
					break;
				case 'sing':
					status(localize('chatPet.singing', "The VS Code pet is singing"));
					break;
				case 'speechless':
					status(localize('chatPet.speechless', "The VS Code pet is speechless"));
					break;
				case 'worry':
					status(localize('chatPet.worried', "The VS Code pet is worried"));
					break;
			}
		}));

		const motionReduced = observableFromEvent(this, this.accessibilityService.onDidChangeReducedMotion, () => this.accessibilityService.isMotionReduced());
		const targetWindow = dom.getWindow(this._button.element);
		const targetWindowId = dom.getWindowId(targetWindow);
		const applicationFocused = observableFromEvent(this, this.hostService.onDidChangeFocus, () => this.hostService.hasFocus);
		const activeWindowId = observableFromEvent(this, this.hostService.onDidChangeActiveWindow, windowId => windowId ?? dom.getWindowId(dom.getActiveWindow()));
		const windowFocused = derived(this, reader => isChatPetWindowActive(applicationFocused.read(reader), activeWindowId.read(reader), targetWindowId));
		this._register(autorun(reader => {
			const wasMotionReduced = this._motionReduced;
			this._motionReduced = motionReduced.read(reader);
			if (this._motionReduced) {
				this._blinkController.setEnabled(false);
			}
			if (!wasMotionReduced && this._motionReduced && this._button.element.classList.contains('throwing')) {
				this._finishThrow();
			}
			const serviceEnabled = this.chatPetService.enabled.read(reader);
			const latestFocusedWidget = isLatestFocusedWidget.read(reader);
			const isWindowFocused = windowFocused.read(reader);
			const scale = this.chatPetService.scale.read(reader);
			if (scale !== this._scale) {
				this._setScale(scale);
			}
			const enabled = isChatPetVisible(serviceEnabled, latestFocusedWidget, isWindowFocused);
			const variant = this.chatPetService.variant.read(reader);
			const variantChanged = variant !== this._variant;
			this._variant = variant;
			const onTheRun = this.chatPetService.onTheRun.read(reader);
			const isDead = this._isDead.read(reader);
			this._button.element.classList.toggle('on-the-run', onTheRun);
			this._button.setAriaLabel(this._getAriaLabel(onTheRun));
			const chatModel = model.read(reader);
			const request = chatModel?.lastRequestObs.read(reader);
			const needsInput = !!request?.response?.isPendingConfirmation.read(reader);
			let confirmationAttentionExpired = this._confirmationAttentionExpired.read(reader);
			if (!needsInput) {
				this._confirmationAttentionScheduler.cancel();
				if (confirmationAttentionExpired) {
					confirmationAttentionExpired = false;
					this._confirmationAttentionExpired.set(false, undefined);
				}
			} else if (!confirmationAttentionExpired && !this._confirmationAttentionScheduler.isScheduled()) {
				this._confirmationAttentionScheduler.schedule();
			}
			const hasActiveRequest = chatModel?.hasActiveRequest.read(reader) ?? false;
			const inputHasContent = hasInput.read(reader);
			this._busy = hasActiveRequest || needsInput;
			let idleExpired = this._idleExpired.read(reader);
			let transientState = this._transientState.read(reader);
			const isDragging = this._isDragging.read(reader);

			if (!this._enablementInitialized || enabled !== this._enabled) {
				const wasInitialized = this._enablementInitialized;
				this._enablementInitialized = true;
				this._enabled = enabled;
				if (enabled) {
					if (isDead) {
						this._showRespawnSequence();
					} else {
						this._startEnableAnimation();
					}
				} else if (wasInitialized) {
					if (serviceEnabled && (!latestFocusedWidget || !isWindowFocused)) {
						this._finishDisable();
					} else {
						this._startDisableAnimation();
					}
				} else {
					this._finishDisable();
				}
			}

			if (!enabled) {
				this._hopController.cancel();
				this._idleScheduler.cancel();
				this._searchScheduler.cancel();
				this._transientScheduler.cancel();
				if (transientState !== undefined) {
					this._transientState.set(undefined, undefined);
				}
				if (this._motionReduced) {
					this._finishDisable();
				}
				return;
			}

			if (isDead) {
				this._hopController.cancel();
				this._idleScheduler.cancel();
				this._searchScheduler.cancel();
				this._transientScheduler.cancel();
				this._showRespawnSequence();
				return;
			}

			if (onTheRun) {
				this._hopController.cancel();
				this._idleScheduler.cancel();
				if (!this._searchScheduler.isScheduled()) {
					this._searchScheduler.schedule();
				}
				const state = transientState === 'searching' || transientState === 'searchingDown' ? transientState : 'onTheRun';
				this._renderState(state, variantChanged);
				return;
			}
			this._searchScheduler.cancel();

			if (this._busy) {
				this._idleScheduler.cancel();
				if (idleExpired) {
					idleExpired = false;
					this._idleExpired.set(false, undefined);
					transientState = this._beginWakeAnimation() ?? transientState;
				}
			} else if (!idleExpired && !this._idleScheduler.isScheduled()) {
				this._idleScheduler.schedule();
			}

			const baseState = getChatPetBaseState(hasActiveRequest, needsInput, confirmationAttentionExpired, inputHasContent, idleExpired);
			if (isChatPetYapState(transientState) && baseState !== 'idle') {
				transientState = undefined;
				this._transientState.set(undefined, undefined);
			}
			const renderedState = getChatPetRenderedState(baseState, transientState, isDragging);
			if (renderedState !== 'jump' || this._motionReduced) {
				this._hopController.cancel();
			}
			this._renderState(renderedState, variantChanged, isDragging);
		}));

		this._register(autorun(reader => {
			const chatModel = model.read(reader);
			const response = chatModel?.lastRequestObs.read(reader)?.response;
			if (!response) {
				return;
			}
			reader.store.add(response.onDidChange(e => {
				if (e.reason === 'completedRequest' && !response.isCanceled) {
					this._showTransientState('buttonPress');
				}
			}));
		}));
	}

	setPlatformTopProvider(provider: () => number | undefined): void {
		this._platformTopProvider = provider;
		if (this._isAirborne()) {
			consoleObservableLogger.debug(`setPlatformTopProvider(provider=${provider}): this._platformTopProvider → ${this._platformTopProvider}`);
			if (this._button.element.classList.contains('throwing')) {
				this._throwGeometryDirty = true;
			}
			return;
		}
		this._updateVerticalPosition();
		consoleObservableLogger.debug(`setPlatformTopProvider(provider=${provider}): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
		if (this._fallLandsOnPlatform && !this._isDragging.get()) {
			if (this._hasCustomPosition) {
				this._setPlatformPosition(this._getCurrentLeft());
			} else {
				this._setDefaultPlatformPosition();
			}
		}
	}

	private _startDrag(event: PointerEvent): void {
		if (!this._enabled || this._isDead.get() || this._isDragging.get() || this._isAirborne() || this.chatPetService.onTheRun.get() || event.button !== 0) {
			consoleObservableLogger.debug(`>>> Entering _startDrag(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting _startDrag(event=${event})`);
			return;
		}
		this._wake();
		dom.EventHelper.stop(event);
		this._button.element.focus();
		const targetWindow = dom.getWindow(this._button.element);
		consoleObservableLogger.debug(`_startDrag(event=${event}): targetWindow → ${targetWindow}`);
		const startX = event.clientX;
		const startY = event.clientY;
		const pointerSamples: ChatPetPointerSample[] = [{ x: startX, y: startY, time: targetWindow.performance.now() }];
		const buttonBounds = this._button.element.getBoundingClientRect();
		consoleObservableLogger.debug(`_startDrag(event=${event}): buttonBounds → ${buttonBounds}`);
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_startDrag(event=${event}): overlayBounds → ${overlayBounds}`);
		const startLeft = buttonBounds.left - overlayBounds.left;
		const startTop = buttonBounds.top - overlayBounds.top;
		let didDrag = false;
		consoleObservableLogger.debug(`_startDrag(event=${event}): didDrag → ${didDrag}`);

		this._dragMonitor.startMonitoring(this._button.element, event.pointerId, event.buttons, moveEvent => {
			const deltaX = moveEvent.clientX - startX;
			const deltaY = moveEvent.clientY - startY;
			const sampleTime = targetWindow.performance.now();
			consoleObservableLogger.debug(`_startDrag(event=${event}): sampleTime → ${sampleTime}`);
			pointerSamples.push({ x: moveEvent.clientX, y: moveEvent.clientY, time: sampleTime });
			while (pointerSamples.length > 2 && sampleTime - pointerSamples[0].time > THROW_VELOCITY_SAMPLE_DURATION) {
				pointerSamples.shift();
			}
			if (!didDrag && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) {
				return;
			}

			if (!didDrag) {
				didDrag = true;
				this._button.element.classList.remove('entering');
				this._button.element.classList.add('dragging');
				this._spriteAnimation.clear();
				this._setDragPosition(startLeft, startTop);
				this._isDragging.set(true, undefined);
			}
			dom.EventHelper.stop(moveEvent, true);
			this._setDragPosition(startLeft + deltaX, startTop + deltaY);
		}, () => {
			this._button.element.classList.remove('dragging', 'resisting', 'soft-resisting');
			if (didDrag) {
				this._suppressNextPointerClick = true;
				this._clickSuppressionScheduler.schedule();
				consoleObservableLogger.debug(`_startDrag(event=${event}): this._suppressNextPointerClick → ${this._suppressNextPointerClick}`);
				const throwVelocity = getChatPetThrowVelocity(pointerSamples, targetWindow.performance.now());
				consoleObservableLogger.debug(`_startDrag(event=${event}): throwVelocity → ${throwVelocity}`);
				if (!this._motionReduced && throwVelocity) {
					this._beginThrow(throwVelocity);
				} else {
					this._beginFall();
				}
			}
		});
	}

	private _setDragPosition(left: number, top: number): void {
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_setDragPosition(left=${left},top=${top}): overlayBounds → ${overlayBounds}`);
		const movementBounds = this.movementBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_setDragPosition(left=${left},top=${top}): movementBounds → ${movementBounds}`);
		const minimumLeft = movementBounds.left - overlayBounds.left;
		const maximumLeft = movementBounds.right - overlayBounds.left - this._button.element.offsetWidth;
		const minimumTop = movementBounds.top - overlayBounds.top;
		const maximumTop = movementBounds.bottom - overlayBounds.top - this._button.element.offsetHeight;
		const [clampedLeft, clampedTop] = getChatPetDragPosition(left, top, minimumLeft, maximumLeft, minimumTop, maximumTop);
		this._button.element.style.left = `${clampedLeft}px`;
		this._button.element.style.top = `${clampedTop}px`;
		this._button.element.style.right = 'auto';
		this._button.element.style.bottom = 'auto';
		this._hasCustomPosition = true;
		this._updateSpeechBubblePosition();
		consoleObservableLogger.debug(`_setDragPosition(left=${left},top=${top}): this._hasCustomPosition → ${this._hasCustomPosition}`);
		if (this._button.element.classList.contains('dragging')) {
			consoleObservableLogger.debug(`>>> Entering _setDragPosition(left=${left},top=${top})`);
			this._updateDragWiggle();
			consoleObservableLogger.debug(`<<< Exiting _setDragPosition(left=${left},top=${top})`);
		}
	}

	private _getFallTarget(): { readonly top: number; readonly landsOnPlatform: boolean } {
		consoleObservableLogger.debug('>>> Entering _getFallTarget()');
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_getFallTarget(): overlayBounds → ${overlayBounds}`);
		const platformBounds = this._getPlatformBounds();
		consoleObservableLogger.debug(`_getFallTarget(): platformBounds → ${platformBounds}`);
		const movementBounds = this.movementBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_getFallTarget(): movementBounds → ${movementBounds}`);
		consoleObservableLogger.debug('<<< Exiting _getFallTarget()');
		return getChatPetFallTarget(
			Number.parseFloat(this._button.element.style.left),
			Number.parseFloat(this._button.element.style.top),
			this._getDisplaySize(),
			this._getDisplaySize(),
			platformBounds.left - overlayBounds.left,
			platformBounds.right - overlayBounds.left,
			platformBounds.top - overlayBounds.top,
			movementBounds.bottom - overlayBounds.top,
		);
	}

	private _updateDragWiggle(): void {
		consoleObservableLogger.debug('>>> Entering _updateDragWiggle()');
		const landsOnPlatform = this._getFallTarget().landsOnPlatform;
		consoleObservableLogger.debug(`_updateDragWiggle(): landsOnPlatform → ${landsOnPlatform}`);
		this._button.element.classList.toggle('soft-resisting', landsOnPlatform);
		this._button.element.classList.toggle('resisting', !landsOnPlatform);
		consoleObservableLogger.debug('<<< Exiting _updateDragWiggle()');
	}

	private _getThrowGeometry(): ChatPetThrowGeometry {
		consoleObservableLogger.debug('>>> Entering _getThrowGeometry()');
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_getThrowGeometry(): overlayBounds → ${overlayBounds}`);
		const movementBounds = this.movementBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_getThrowGeometry(): movementBounds → ${movementBounds}`);
		const platformBounds = this._getPlatformBounds();
		consoleObservableLogger.debug(`_getThrowGeometry(): platformBounds → ${platformBounds}`);
		const displaySize = this._getDisplaySize();
		consoleObservableLogger.debug('<<< Exiting _getThrowGeometry()');
		return {
			bounds: {
				minimumLeft: movementBounds.left - overlayBounds.left,
				maximumLeft: Math.max(movementBounds.left - overlayBounds.left, movementBounds.right - overlayBounds.left - displaySize),
				minimumTop: movementBounds.top - overlayBounds.top,
			},
			displaySize,
			overlayLeft: overlayBounds.left,
			overlayTop: overlayBounds.top,
			platformLeft: platformBounds.left - overlayBounds.left,
			platformRight: platformBounds.right - overlayBounds.left,
			platformTop: platformBounds.top - overlayBounds.top,
			floorTop: movementBounds.bottom - overlayBounds.top - displaySize,
		};
	}

	private _beginThrow(velocity: ChatPetThrowVelocity): void {
		const targetWindow = dom.getWindow(this._button.element);
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): targetWindow → ${targetWindow}`);
		let geometry = this._getThrowGeometry();
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): geometry → ${geometry}`);
		const buttonBounds = this._button.element.getBoundingClientRect();
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): buttonBounds → ${buttonBounds}`);
		let motion: ChatPetThrowMotion = {
			left: buttonBounds.left - geometry.overlayLeft,
			top: buttonBounds.top - geometry.overlayTop,
			x: velocity.x,
			y: velocity.y,
		};
		let rotation = 0;
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): rotation → ${rotation}`);
		let wallImpact: { readonly wall: ChatPetWall; readonly endsAt: number } | undefined;
		const startTime = targetWindow.performance.now();
		let lastFrameTime = startTime;
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): lastFrameTime → ${lastFrameTime}`);

		if (velocity.x !== 0) {
			consoleObservableLogger.debug(`>>> Entering _beginThrow(velocity=${velocity})`);
			consoleObservableLogger.debug(`<<< Exiting _beginThrow(velocity=${velocity})`);
			this._setFacingDirection(velocity.x < 0 ? 'left' : 'right');
		}
		this._transientScheduler.cancel();
		this._throwWallImpact = undefined;
		this._throwGeometryDirty = false;
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): this._throwWallImpact → ${this._throwWallImpact}`);
		this._fallLandsOnPlatform = false;
		this._setThrowPosition(motion.left, motion.top);
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
		this._transientState.set('falling', undefined);
		this._isDragging.set(false, undefined);
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): this._fallLandsOnPlatform → ${this._fallLandsOnPlatform}`);
		this._renderState('falling', true);
		this._button.element.classList.add('throwing');

		const animationDisposables = new DisposableStore();
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): animationDisposables → ${animationDisposables}`);
		const scheduledFrame = animationDisposables.add(new MutableDisposable<IDisposable>());
		consoleObservableLogger.debug(`_beginThrow(velocity=${velocity}): scheduledFrame → ${scheduledFrame}`);
		const scheduleFrame = () => {
			consoleObservableLogger.debug('>>> Entering scheduleFrame()');
			scheduledFrame.value = dom.scheduleAtNextAnimationFrame(targetWindow, updateFrame);
			consoleObservableLogger.debug('<<< Exiting scheduleFrame()');
			consoleObservableLogger.debug(`>>> Entering scheduleFrame(delay=${delay})`);
			consoleObservableLogger.debug(`<<< Exiting scheduleFrame(delay=${delay})`);
		};
		const updateFrame = () => {
			consoleObservableLogger.debug('>>> Entering updateFrame()');
			if (this._throwAnimation.value !== animationDisposables) {
				return;
			}

			const now = targetWindow.performance.now();
			consoleObservableLogger.debug(`updateFrame(): now → ${now}`);
			if (this._throwGeometryDirty) {
				geometry = this._getThrowGeometry();
				this._throwGeometryDirty = false;
				motion = {
					...motion,
					left: getChatPetHorizontalPosition(motion.left, geometry.bounds.minimumLeft, geometry.bounds.maximumLeft),
				};
				this._setThrowPosition(motion.left, motion.top);
				consoleObservableLogger.debug(`updateFrame(): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
			}
			if (shouldSettleChatPetThrow(startTime, now, motion.top, motion.y, geometry.floorTop)) {
				this._finishThrow();
				return;
			}
			if (wallImpact) {
				if (now < wallImpact.endsAt) {
					scheduleFrame();
					return;
				}

				motion = {
					...motion,
					...getChatPetWallReboundVelocity(motion),
				};
				rotation = wallImpact.wall === 'left' ? -90 : 90;
				this._button.element.style.transform = `rotate(${rotation}deg)`;
				wallImpact = undefined;
				lastFrameTime = now;
				this._transientState.set('falling', undefined);
				scheduleFrame();
				return;
			}

			const elapsed = Math.min(THROW_MAX_FRAME_DURATION, Math.max(0, now - lastFrameTime));
			consoleObservableLogger.debug(`updateFrame(): elapsed → ${elapsed}`);
			lastFrameTime = now;
			consoleObservableLogger.debug(`updateFrame(): lastFrameTime → ${lastFrameTime}`);
			const previousLeft = motion.left;
			const previousTop = motion.top;
			const step = advanceChatPetThrow(motion, elapsed, geometry.bounds);
			consoleObservableLogger.debug(`updateFrame(): step → ${step}`);
			motion = step;
			rotation = getChatPetThrowRotation(rotation, motion.left - previousLeft, motion.y, elapsed);
			this._setThrowPosition(motion.left, motion.top);

			const landing = getChatPetThrowLanding(previousLeft, previousTop, motion.left, motion.top, geometry.displaySize, geometry.displaySize, geometry.platformLeft, geometry.platformRight, geometry.platformTop, geometry.floorTop);
			consoleObservableLogger.debug(`updateFrame(): landing → ${landing}`);
			if (motion.y >= 0 && landing) {
				motion = {
					...motion,
					left: landing.left,
					top: landing.top,
				};
				this._setThrowPosition(motion.left, motion.top);
				this._finishThrow(true, landing);
				return;
			}

			if (step.wall) {
				this._throwWallImpact = step.wall;
				wallImpact = { wall: step.wall, endsAt: now + CHAT_PET_WALL_IMPACT_DURATION };
				consoleObservableLogger.debug(`updateFrame(): wallImpact → ${wallImpact}`);
				this._setFacingDirection(step.wall);
				rotation = step.wall === 'left' ? -90 : 90;
				consoleObservableLogger.debug(`updateFrame(): rotation → ${rotation}`);
				this._button.element.style.transform = `rotate(${rotation}deg)`;
				this._transientState.set('wallImpact', undefined);
				scheduleFrame();
				consoleObservableLogger.debug(`updateFrame(): this._throwWallImpact → ${this._throwWallImpact}`);
				return;
			}

			this._button.element.style.transform = `rotate(${rotation}deg)`;
			scheduleFrame();
			consoleObservableLogger.debug('<<< Exiting updateFrame()');
		};

		this._throwAnimation.value = animationDisposables;
		scheduleFrame();
	}

	private _setThrowPosition(left: number, top: number): void {
		consoleObservableLogger.debug(`>>> Entering _setThrowPosition(left=${left},top=${top})`);
		this._button.element.style.left = `${left}px`;
		this._button.element.style.top = `${top}px`;
		this._button.element.style.right = 'auto';
		this._button.element.style.bottom = 'auto';
		this._hasCustomPosition = true;
		consoleObservableLogger.debug(`_setThrowPosition(left=${left},top=${top}): this._hasCustomPosition → ${this._hasCustomPosition}`);
	}

	private _getThrowSettleTarget(): { readonly top: number; readonly landsOnPlatform: true } {
		consoleObservableLogger.debug('>>> Entering _getThrowSettleTarget()');
		const geometry = this._getThrowGeometry();
		consoleObservableLogger.debug('<<< Exiting _getThrowSettleTarget()');
		return {
			top: geometry.platformTop - geometry.displaySize,
			landsOnPlatform: true,
		};
	}

	private _finishThrow(announce = true, target?: { readonly top: number; readonly landsOnPlatform: boolean }): void {
		if (!this._button.element.classList.contains('throwing')) {
			consoleObservableLogger.debug(`>>> Entering _finishThrow(announce=${announce},target=${target})`);
			return;
		}

		const resolvedTarget = target ?? this._getThrowSettleTarget();
		consoleObservableLogger.debug(`_finishThrow(announce=${announce},target=${target}): resolvedTarget → ${resolvedTarget}`);
		const wallImpact = this._throwWallImpact;
		this._throwWallImpact = undefined;
		this._throwGeometryDirty = false;
		consoleObservableLogger.debug(`_finishThrow(announce=${announce},target=${target}): this._throwWallImpact → ${this._throwWallImpact}`);
		this._throwAnimation.clear();
		this._button.element.style.transform = '';
		consoleObservableLogger.debug(`_finishThrow(announce=${announce},target=${target}): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
		this._button.element.style.top = `${resolvedTarget.top}px`;
		this._button.element.getBoundingClientRect();
		this._button.element.classList.remove('throwing');
		this._fallLandsOnPlatform = resolvedTarget.landsOnPlatform;
		this._completeFall(announce, wallImpact);
		consoleObservableLogger.debug(`_finishThrow(announce=${announce},target=${target}): this._fallLandsOnPlatform → ${this._fallLandsOnPlatform}`);
	}

	private _isAirborne(): boolean {
		consoleObservableLogger.debug('>>> Entering _isAirborne()');
		consoleObservableLogger.debug('<<< Exiting _isAirborne()');
		return this._button.element.classList.contains('falling') || this._button.element.classList.contains('throwing');
	}

	private _beginFall(): void {
		const top = Number.parseFloat(this._button.element.style.top);
		consoleObservableLogger.debug(`_beginFall(): top → ${top}`);
		const target = this._getFallTarget();
		consoleObservableLogger.debug(`_beginFall(): target → ${target}`);
		this._transientScheduler.cancel();
		this._throwAnimation.clear();
		this._throwWallImpact = undefined;
		this._throwGeometryDirty = false;
		consoleObservableLogger.debug(`_beginFall(): this._throwWallImpact → ${this._throwWallImpact}`);
		this._button.element.style.transform = '';
		this._button.element.classList.remove('throwing');
		consoleObservableLogger.debug(`_beginFall(): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
		this._button.element.classList.remove('resisting', 'soft-resisting');
		this._fallLandsOnPlatform = target.landsOnPlatform;
		this._transientState.set('falling', undefined);
		consoleObservableLogger.debug(`_beginFall(): this._fallLandsOnPlatform → ${this._fallLandsOnPlatform}`);
		this._isDragging.set(false, undefined);
		this._renderState('falling', true);
		this._button.element.style.transitionDuration = `${getChatPetFallDuration(target.top - top)}ms`;
		this._button.element.getBoundingClientRect();
		this._button.element.classList.add('falling');
		this._button.element.style.top = `${target.top}px`;
		if (this._motionReduced || Math.abs(target.top - top) <= POSITION_EPSILON) {
			consoleObservableLogger.debug('>>> Entering _beginFall()');
			this._finishFall();
			consoleObservableLogger.debug('<<< Exiting _beginFall()');
		}
	}

	private _finishFall(announce = true): void {
		if (!this._button.element.classList.contains('falling')) {
			consoleObservableLogger.debug(`>>> Entering _finishFall(announce=${announce})`);
			consoleObservableLogger.debug(`<<< Exiting _finishFall(announce=${announce})`);
			return;
		}
		this._button.element.classList.remove('falling');
		this._button.element.style.transitionDuration = '';
		this._completeFall(announce);
	}

	private _completeFall(announce: boolean, wallImpact?: ChatPetWall): void {
		if (this._fallLandsOnPlatform) {
			consoleObservableLogger.debug(`>>> Entering _completeFall(announce=${announce},wallImpact=${wallImpact})`);
			const respawned = this._respawnPhase === 'falling';
			this._respawnPhase = 'none';
			consoleObservableLogger.debug(`_completeFall(announce=${announce},wallImpact=${wallImpact}): respawned → ${respawned}`);
			this._respawnPosition = undefined;
			const left = this._getCurrentLeft();
			consoleObservableLogger.debug(`_completeFall(announce=${announce},wallImpact=${wallImpact}): left → ${left}`);
			this._setPlatformPosition(left);
			if (announce) {
				this._showTransientState('splat');
				consoleObservableLogger.debug(`_completeFall(announce=${announce},wallImpact=${wallImpact}): this._respawnPhase → ${this._respawnPhase}`);
				if (respawned) {
					status(localize('chatPet.respawned', "The VS Code pet respawned"));
				} else if (wallImpact === 'left') {
					status(localize('chatPet.bouncedOffLeftWall', "The VS Code pet bounced off the left wall and landed on the chat input"));
				} else if (wallImpact === 'right') {
					status(localize('chatPet.bouncedOffRightWall', "The VS Code pet bounced off the right wall and landed on the chat input"));
				} else {
					status(localize('chatPet.landed', "The VS Code pet landed on the chat input"));
				}
			}
			consoleObservableLogger.debug(`<<< Exiting _completeFall(announce=${announce},wallImpact=${wallImpact})`);
			return;
		}

		this._deathPosition = [
			Number.parseFloat(this._button.element.style.left),
			Number.parseFloat(this._button.element.style.top),
		];
		this._respawnPhase = 'none';
		consoleObservableLogger.debug(`_completeFall(announce=${announce},wallImpact=${wallImpact}): this._deathPosition → ${this._deathPosition}`);
		this._respawnPosition = undefined;
		this._button.element.classList.add('hidden');
		this._button.element.tabIndex = -1;
		this._isDead.set(true, undefined);
		if (announce) {
			if (wallImpact === 'left') {
				status(localize('chatPet.bouncedOffLeftWallAndFell', "The VS Code pet bounced off the left wall, fell off, and will respawn automatically"));
			} else if (wallImpact === 'right') {
				status(localize('chatPet.bouncedOffRightWallAndFell', "The VS Code pet bounced off the right wall, fell off, and will respawn automatically"));
			} else {
				status(localize('chatPet.fellOff', "The VS Code pet fell off and will respawn automatically"));
			}
		}
	}

	private _showContextMenu(event: MouseEvent): void {
		this._contextMenuVisible = true;
		const onTheRun = this.chatPetService.onTheRun.get();
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): onTheRun → ${onTheRun}`);
		const actions = new DisposableStore();
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): actions → ${actions}`);
		this._contextMenuActions.value = actions;
		const stable = actions.add(new Action('chat.pet.variant.stable', localize('chatPet.variant.stable.action', "Stable Colors"), undefined, true, () => this.chatPetService.setVariant('stable')));
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): stable → ${stable}`);
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): this._contextMenuVisible → ${this._contextMenuVisible}`);
		stable.checked = this.chatPetService.variant.get() === 'stable';
		const insiders = actions.add(new Action('chat.pet.variant.insiders', localize('chatPet.variant.insiders.action', "Insiders Colors"), undefined, true, () => this.chatPetService.setVariant('insiders')));
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): insiders → ${insiders}`);
		insiders.checked = this.chatPetService.variant.get() === 'insiders';
		const grow = actions.add(new Action('chat.pet.grow', localize('chatPet.grow.action', "Grow"), undefined, true, () => {
			consoleObservableLogger.debug(`>>> Entering _showContextMenu(event=${event})`);
			const scale = getChatPetScale(this._scale, CHAT_PET_SCALE_STEP);
			this.chatPetService.setScale(scale);
			consoleObservableLogger.debug(`<<< Exiting _showContextMenu(event=${event})`);
			status(localize('chatPet.grew', "VS Code pet size: {0} percent", Math.round(scale * 100)));
		}));
		const shrink = actions.add(new Action('chat.pet.shrink', localize('chatPet.shrink.action', "Shrink"), undefined, this._scale > CHAT_PET_MIN_SCALE, () => {
			const scale = getChatPetScale(this._scale, -CHAT_PET_SCALE_STEP);
			consoleObservableLogger.debug(`_showContextMenu(event=${event}): scale → ${scale}`);
			this.chatPetService.setScale(scale);
			status(localize('chatPet.shrank', "VS Code pet size: {0} percent", Math.round(scale * 100)));
		}));
		const onTheRunAction = actions.add(new Action(
			'chat.pet.onTheRun',
			onTheRun ? localize('chatPet.comeBack.action', "Come Back") : localize('chatPet.goOnTheRun.action', "Go on the Run"),
			undefined,
			true,
			() => {
				this._transientState.set(undefined, undefined);
				consoleObservableLogger.debug(`_showContextMenu(event=${event}): shrink → ${shrink}`);
				this.chatPetService.setOnTheRun(!onTheRun);
			}
		));
		const interactionSeparator = new Separator();
		consoleObservableLogger.debug(`_showContextMenu(event=${event}): onTheRunAction → ${onTheRunAction}`);
		const appearanceSeparator = new Separator();
		this.contextMenuService.showContextMenu({
			getAnchor: () => new StandardMouseEvent(dom.getWindow(this._button.element), event),
			getActions: (): IAction[] => [
				onTheRunAction,
				interactionSeparator,
				grow,
				shrink,
				appearanceSeparator,
				stable,
				insiders,
			],
			onHide: () => {
				this._contextMenuVisible = false;
				consoleObservableLogger.debug(`_showContextMenu(event=${event}): interactionSeparator → ${interactionSeparator}`);
				consoleObservableLogger.debug(`_showContextMenu(event=${event}): appearanceSeparator → ${appearanceSeparator}`);
				if (this._contextMenuActions.value === actions) {
					this._contextMenuActions.clear();
				}
			},
		});
	}

	private _onKeyDown(event: KeyboardEvent): void {
		const hasPointerInteraction = this._isDragging.get() || this._dragMonitor.isMonitoring();
		consoleObservableLogger.debug(`_onKeyDown(event=${event}): hasPointerInteraction → ${hasPointerInteraction}`);
		if (!isChatPetKeyboardInteractionEnabled(this._enabled, this._isDead.get(), hasPointerInteraction, this._isAirborne(), this.chatPetService.onTheRun.get())) {
			consoleObservableLogger.debug(`>>> Entering _onKeyDown(event=${event})`);
			consoleObservableLogger.debug(`<<< Exiting _onKeyDown(event=${event})`);
			return;
		}
		const keyboardEvent = new StandardKeyboardEvent(event);
		consoleObservableLogger.debug(`_onKeyDown(event=${event}): keyboardEvent → ${keyboardEvent}`);
		let direction = 0;
		consoleObservableLogger.debug(`_onKeyDown(event=${event}): direction → ${direction}`);
		let throwRequested = false;
		consoleObservableLogger.debug(`_onKeyDown(event=${event}): throwRequested → ${throwRequested}`);
		if (keyboardEvent.equals(KeyMod.Shift | KeyCode.LeftArrow)) {
			direction = -1;
			throwRequested = true;
		} else if (keyboardEvent.equals(KeyMod.Shift | KeyCode.RightArrow)) {
			direction = 1;
			throwRequested = true;
		} else if (keyboardEvent.equals(KeyCode.LeftArrow)) {
			direction = -1;
		} else if (keyboardEvent.equals(KeyCode.RightArrow)) {
			direction = 1;
		} else {
			return;
		}

		this._wake();
		keyboardEvent.preventDefault();
		keyboardEvent.stopPropagation();
		const facingDirection = direction < 0 ? 'left' : 'right';
		consoleObservableLogger.debug(`_onKeyDown(event=${event}): facingDirection → ${facingDirection}`);
		if (this._transientState.get() === 'dizzy' || this._recordDirectionChange(facingDirection)) {
			return;
		}
		this._setFacingDirection(facingDirection);
		if (throwRequested && !this._motionReduced) {
			this._beginThrow({
				x: direction * THROW_KEYBOARD_HORIZONTAL_VELOCITY,
				y: -THROW_KEYBOARD_UPWARD_VELOCITY,
			});
			status(direction < 0
				? localize('chatPet.thrownLeft', "The VS Code pet was thrown toward the left wall")
				: localize('chatPet.thrownRight', "The VS Code pet was thrown toward the right wall"));
			return;
		}
		this._hopController.request(direction, this._motionReduced);
		status(direction < 0
			? localize('chatPet.movedLeft', "VS Code pet moved left")
			: localize('chatPet.movedRight', "VS Code pet moved right"));
	}

	private _getAriaLabel(onTheRun: boolean): string {
		consoleObservableLogger.debug(`>>> Entering _getAriaLabel(onTheRun=${onTheRun})`);
		consoleObservableLogger.debug(`<<< Exiting _getAriaLabel(onTheRun=${onTheRun})`);
		return onTheRun
			? localize('chatPet.restore', "Bring back the VS Code pet")
			: localize('chatPet.interact', "Interact with the VS Code pet. Drag it around the chat, or flick it toward either side to throw it. Use the left and right arrow keys to make it hop, or hold Shift to throw it toward a wall. Use the context menu to put it on the run.");
	}

	private _getCurrentLeft(): number {
		consoleObservableLogger.debug('>>> Entering _getCurrentLeft()');
		consoleObservableLogger.debug('<<< Exiting _getCurrentLeft()');
		return this._button.element.offsetLeft;
	}

	private _getDisplaySize(): number {
		consoleObservableLogger.debug('>>> Entering _getDisplaySize()');
		consoleObservableLogger.debug('<<< Exiting _getDisplaySize()');
		return CHAT_PET_SOURCE_SIZE / 2 * this._scale;
	}

	private _setScale(scale: number): void {
		this._scale = scale;
		const displaySize = this._getDisplaySize();
		this._button.element.style.width = `${displaySize}px`;
		consoleObservableLogger.debug(`_setScale(scale=${scale}): displaySize → ${displaySize}`);
		consoleObservableLogger.debug(`_setScale(scale=${scale}): this._scale → ${this._scale}`);
		this._button.element.style.height = `${displaySize}px`;
		this._visual.style.transform = `scale(${scale})`;
		if (this._button.element.classList.contains('throwing')) {
			consoleObservableLogger.debug(`>>> Entering _setScale(scale=${scale})`);
			consoleObservableLogger.debug(`<<< Exiting _setScale(scale=${scale})`);
			this._throwGeometryDirty = true;
		}
		if (this._isDead.get() || this._isDragging.get() || this._isAirborne()) {
			consoleObservableLogger.debug(`_setScale(scale=${scale}): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
			return;
		}
		if (this._fallLandsOnPlatform) {
			if (this._hasCustomPosition) {
				this._setPlatformPosition(this._getCurrentLeft());
			} else {
				this._setDefaultPlatformPosition();
			}
		} else {
			this._updateVerticalPosition();
			if (this._hasCustomPosition) {
				this._setHorizontalPosition(this._getCurrentLeft());
			} else {
				this._setDefaultHorizontalPosition();
			}
		}
	}

	private _setHorizontalPosition(left: number): boolean {
		const bounds = this._getHorizontalBounds();
		consoleObservableLogger.debug(`_setHorizontalPosition(left=${left}): bounds → ${bounds}`);
		if (!bounds) {
			consoleObservableLogger.debug(`>>> Entering _setHorizontalPosition(left=${left})`);
			consoleObservableLogger.debug(`<<< Exiting _setHorizontalPosition(left=${left})`);
			return false;
		}
		const { minimumLeft, maximumLeft } = bounds;
		const clampedLeft = getChatPetHorizontalPosition(left, minimumLeft, maximumLeft);
		consoleObservableLogger.debug(`_setHorizontalPosition(left=${left}): clampedLeft → ${clampedLeft}`);
		this._button.element.style.left = `${clampedLeft}px`;
		this._button.element.style.right = 'auto';
		this._positionInitialized = true;
		this._hasCustomPosition = true;
		consoleObservableLogger.debug(`_setHorizontalPosition(left=${left}): this._positionInitialized → ${this._positionInitialized}`);
		const relativePosition = getChatPetRelativeHorizontalPosition(clampedLeft, minimumLeft, maximumLeft);
		if (relativePosition !== undefined) {
			this.chatPetService.setHorizontalPosition(relativePosition);
			consoleObservableLogger.debug(`_setHorizontalPosition(left=${left}): this._hasCustomPosition → ${this._hasCustomPosition}`);
		}
		this._updateSpeechBubblePosition();
		consoleObservableLogger.debug(`_setHorizontalPosition(left=${left}): relativePosition → ${relativePosition}`);
		return clampedLeft !== left;
	}

	private _setDefaultHorizontalPosition(): void {
		const bounds = this._getHorizontalBounds();
		consoleObservableLogger.debug(`_setDefaultHorizontalPosition(): bounds → ${bounds}`);
		consoleObservableLogger.debug('>>> Entering _setDefaultHorizontalPosition()');
		if (!bounds) {
			return;
		}
		const { minimumLeft, maximumLeft } = bounds;
		this._button.element.style.left = `${getChatPetDefaultHorizontalPosition(minimumLeft, maximumLeft)}px`;
		this._button.element.style.right = 'auto';
		this._positionInitialized = true;
		this._hasCustomPosition = false;
		consoleObservableLogger.debug(`_setDefaultHorizontalPosition(): this._positionInitialized → ${this._positionInitialized}`);
		this._updateSpeechBubblePosition();
	}

	private _getHorizontalBounds(): { readonly minimumLeft: number; readonly maximumLeft: number } | undefined {
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_getHorizontalBounds(): overlayBounds → ${overlayBounds}`);
		consoleObservableLogger.debug('>>> Entering _getHorizontalBounds()');
		const inputBounds = this.dragBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_getHorizontalBounds(): inputBounds → ${inputBounds}`);
		if (overlayBounds.width <= 0 || inputBounds.width <= 0) {
		consoleObservableLogger.debug('<<< Exiting _getHorizontalBounds()');
			return undefined;
		}
		return {
			minimumLeft: inputBounds.left - overlayBounds.left,
			maximumLeft: inputBounds.right - overlayBounds.left - this._getDisplaySize(),
		};
	}

	private _getPlatformBounds(): { readonly left: number; readonly right: number; readonly top: number } {
		consoleObservableLogger.debug('>>> Entering _getPlatformBounds()');
		const hostBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_getPlatformBounds(): hostBounds → ${hostBounds}`);
		const inputBounds = this.dragBounds.getBoundingClientRect();
		consoleObservableLogger.debug('<<< Exiting _getPlatformBounds()');
		return {
			left: inputBounds.left,
			right: inputBounds.right,
			top: getChatPetPlatformTop(hostBounds.top, inputBounds.top, this._platformTopProvider?.()),
		};
	}

	private _updateVerticalPosition(): void {
		consoleObservableLogger.debug('>>> Entering _updateVerticalPosition()');
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateVerticalPosition(): overlayBounds → ${overlayBounds}`);
		const platformTop = this._getPlatformBounds().top;
		consoleObservableLogger.debug(`_updateVerticalPosition(): platformTop → ${platformTop}`);
		this._button.element.style.bottom = `calc(100% - ${platformTop - overlayBounds.top}px)`;
		consoleObservableLogger.debug('<<< Exiting _updateVerticalPosition()');
	}

	private _setPlatformPosition(left: number): void {
		consoleObservableLogger.debug(`>>> Entering _setPlatformPosition(left=${left})`);
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_setPlatformPosition(left=${left}): overlayBounds → ${overlayBounds}`);
		const platformBounds = this._getPlatformBounds();
		consoleObservableLogger.debug(`_setPlatformPosition(left=${left}): platformBounds → ${platformBounds}`);
		this._button.element.style.top = `${platformBounds.top - overlayBounds.top - this._getDisplaySize()}px`;
		this._button.element.style.bottom = 'auto';
		this._setHorizontalPosition(left);
		consoleObservableLogger.debug(`<<< Exiting _setPlatformPosition(left=${left})`);
	}

	private _setDefaultPlatformPosition(): void {
		consoleObservableLogger.debug('>>> Entering _setDefaultPlatformPosition()');
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_setDefaultPlatformPosition(): overlayBounds → ${overlayBounds}`);
		const platformBounds = this._getPlatformBounds();
		consoleObservableLogger.debug(`_setDefaultPlatformPosition(): platformBounds → ${platformBounds}`);
		this._button.element.style.top = `${platformBounds.top - overlayBounds.top - this._getDisplaySize()}px`;
		this._button.element.style.bottom = 'auto';
		this._setDefaultHorizontalPosition();
		consoleObservableLogger.debug('<<< Exiting _setDefaultPlatformPosition()');
	}

	private _showRespawnSequence(): void {
		this._blinkController.setEnabled(false);
		this._button.element.classList.add('hidden');
		this._button.element.tabIndex = -1;
		const startsDespawning = this._respawnPhase === 'none';
		consoleObservableLogger.debug(`_showRespawnSequence(): startsDespawning → ${startsDespawning}`);
		consoleObservableLogger.debug('>>> Entering _showRespawnSequence()');
		if (startsDespawning) {
			this._respawnPhase = 'despawning';
		}
		if (this._respawnPhase !== 'despawning' && this._respawnPhase !== 'respawning') {
			return;
		}
		this._respawnEffect.container.classList.remove('hidden');
		consoleObservableLogger.debug(`_showRespawnSequence(): this._respawnPhase → ${this._respawnPhase}`);
		this._updateRespawnEffectPosition();
		this._startRespawnEffectAnimation();
		if (startsDespawning) {
			this._respawnEffectScheduler.schedule(this._motionReduced ? RESPAWN_EFFECT_REDUCED_MOTION_DURATION : RESPAWN_EFFECT_DURATION);
		}
		consoleObservableLogger.debug('<<< Exiting _showRespawnSequence()');
	}

	private _updateRespawnEffectPosition(): void {
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateRespawnEffectPosition(): overlayBounds → ${overlayBounds}`);
		const movementBounds = this.movementBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateRespawnEffectPosition(): movementBounds → ${movementBounds}`);
		const displaySize = this._getDisplaySize();
		consoleObservableLogger.debug(`_updateRespawnEffectPosition(): displaySize → ${displaySize}`);
		let left: number;
		let top: number;
		if (this._respawnPhase === 'despawning') {
			consoleObservableLogger.debug('>>> Entering _updateRespawnEffectPosition()');
			if (!this._deathPosition) {
				return;
			}
			const minimumLeft = movementBounds.left - overlayBounds.left;
			const maximumLeft = movementBounds.right - overlayBounds.left - displaySize;
			const minimumTop = movementBounds.top - overlayBounds.top;
			const maximumTop = movementBounds.bottom - overlayBounds.top - displaySize;
			[left, top] = getChatPetDragPosition(this._deathPosition[0], this._deathPosition[1], minimumLeft, maximumLeft, minimumTop, maximumTop);
			this._deathPosition = [left, top];
		} else if (this._respawnPhase === 'respawning') {
			consoleObservableLogger.debug(`_updateRespawnEffectPosition(): this._deathPosition → ${this._deathPosition}`);
			const inputBounds = this.dragBounds.getBoundingClientRect();
			consoleObservableLogger.debug(`_updateRespawnEffectPosition(): inputBounds → ${inputBounds}`);
			const minimumLeft = inputBounds.left - overlayBounds.left;
			const maximumLeft = inputBounds.right - overlayBounds.left - displaySize;
			left = getChatPetDefaultHorizontalPosition(minimumLeft, maximumLeft);
			top = movementBounds.top - overlayBounds.top;
			this._respawnPosition = [left, top];
		} else {
			return;
		}
		this._respawnEffect.container.style.left = `${left}px`;
		consoleObservableLogger.debug(`_updateRespawnEffectPosition(): this._respawnPosition → ${this._respawnPosition}`);
		consoleObservableLogger.debug(`_updateRespawnEffectPosition(): left → ${left}`);
		this._respawnEffect.container.style.top = `${top}px`;
	}

	private _showRespawnEffect(): void {
		if (!this._enabled || !this._isDead.get() || this._respawnPhase !== 'despawning') {
			consoleObservableLogger.debug('>>> Entering _showRespawnEffect()');
			consoleObservableLogger.debug('<<< Exiting _showRespawnEffect()');
			return;
		}
		this._respawnPhase = 'respawning';
		this._respawnAnimation.clear();
		this._updateRespawnEffectPosition();
		consoleObservableLogger.debug(`_showRespawnEffect(): this._respawnPhase → ${this._respawnPhase}`);
		this._startRespawnEffectAnimation();
		this._respawnFallScheduler.schedule(this._motionReduced ? RESPAWN_EFFECT_REDUCED_MOTION_DURATION : RESPAWN_EFFECT_DURATION);
		status(localize('chatPet.respawning', "The VS Code pet is respawning"));
	}

	private _startRespawnEffectAnimation(): void {
		if (this._respawnPhase !== 'despawning' && this._respawnPhase !== 'respawning') {
			consoleObservableLogger.debug('>>> Entering _startRespawnEffectAnimation()');
			consoleObservableLogger.debug('<<< Exiting _startRespawnEffectAnimation()');
			return;
		}
		const sources = getRespawnSpriteSources(this._variant);
		consoleObservableLogger.debug(`_startRespawnEffectAnimation(): sources → ${sources}`);
		const source = this._motionReduced ? sources.reducedMotion : sources.animated;
		if (!isChatPetImageSource(this._respawnEffect.image, source.url)) {
			this._respawnAnimation.clear();
			this._respawnEffect.image.removeAttribute('src');
			this._respawnEffect.image.src = source.url;
			return;
		}
		if (this._respawnEffect.image.complete && this._respawnEffect.image.naturalWidth > 0) {
			this._respawnAnimation.clear();
			this._startSpriteAnimation(source, this._respawnEffect, this._respawnAnimation, undefined, this._respawnPhase === 'despawning');
		}
	}

	private _beginRespawnFall(): void {
		if (!this._enabled || !this._isDead.get() || this._respawnPhase !== 'respawning') {
			consoleObservableLogger.debug('>>> Entering _beginRespawnFall()');
			consoleObservableLogger.debug('<<< Exiting _beginRespawnFall()');
			return;
		}
		this._respawnPhase = 'falling';
		this._respawnAnimation.clear();
		this._respawnEffect.container.classList.add('hidden');
		consoleObservableLogger.debug(`_beginRespawnFall(): this._respawnPhase → ${this._respawnPhase}`);
		this._deathPosition = undefined;
		this._fallLandsOnPlatform = true;
		consoleObservableLogger.debug(`_beginRespawnFall(): this._deathPosition → ${this._deathPosition}`);
		this._transientState.set('falling', undefined);
		this._button.element.classList.remove('falling', 'throwing', 'dragging', 'resisting', 'soft-resisting');
		consoleObservableLogger.debug(`_beginRespawnFall(): this._fallLandsOnPlatform → ${this._fallLandsOnPlatform}`);
		this._button.element.style.transform = '';
		this._button.element.classList.remove('hidden');
		this._button.element.tabIndex = 0;
		if (!this._respawnPosition) {
			this._updateRespawnEffectPosition();
		}
		const [spawnLeft, spawnTop] = this._respawnPosition ?? [this._getCurrentLeft(), 0];
		this._button.element.style.left = `${spawnLeft}px`;
		this._button.element.style.right = 'auto';
		this._hasCustomPosition = false;
		const overlayBounds = this._overlay.getBoundingClientRect();
		consoleObservableLogger.debug(`_beginRespawnFall(): this._hasCustomPosition → ${this._hasCustomPosition}`);
		consoleObservableLogger.debug(`_beginRespawnFall(): overlayBounds → ${overlayBounds}`);
		const platformBounds = this._getPlatformBounds();
		const startTop = spawnTop;
		consoleObservableLogger.debug(`_beginRespawnFall(): platformBounds → ${platformBounds}`);
		const targetTop = platformBounds.top - overlayBounds.top - this._getDisplaySize();
		consoleObservableLogger.debug(`_beginRespawnFall(): targetTop → ${targetTop}`);
		this._button.element.style.top = `${startTop}px`;
		this._button.element.style.bottom = 'auto';
		this._button.element.style.transitionDuration = `${getChatPetFallDuration(targetTop - startTop)}ms`;
		this._renderState('falling', true);
		this._isDead.set(false, undefined);
		this._button.element.getBoundingClientRect();
		this._button.element.classList.add('falling');
		this._button.element.style.top = `${targetTop}px`;
		if (this._motionReduced || startTop === targetTop) {
			this._finishFall();
		}
	}

	private _updateSpeechBubblePosition(): void {
		const buttonBounds = this._button.element.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateSpeechBubblePosition(): buttonBounds → ${buttonBounds}`);
		const inputBounds = this.dragBounds.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateSpeechBubblePosition(): inputBounds → ${inputBounds}`);
		this._button.element.classList.toggle('speech-bubble-left', shouldPlaceChatPetSpeechBubbleLeft(this._renderedState, buttonBounds.right, inputBounds.right, this._scale));
		const wideSpriteOffset = getChatPetWideSpriteHorizontalOffset(this._renderedState, this._facingController.direction, buttonBounds.left, buttonBounds.right, inputBounds.left, inputBounds.right, this._scale);
		consoleObservableLogger.debug(`_updateSpeechBubblePosition(): wideSpriteOffset → ${wideSpriteOffset}`);
		consoleObservableLogger.debug('>>> Entering _updateSpeechBubblePosition()');
		if (this._activeSprite) {
			this._activeSprite.container.style.transform = wideSpriteOffset === 0 ? '' : `translateX(${wideSpriteOffset}px)`;
			consoleObservableLogger.debug('<<< Exiting _updateSpeechBubblePosition()');
		}
	}

	private _updateGaze(): void {
		if (!this._cursorPosition) {
			consoleObservableLogger.debug('>>> Entering _updateGaze()');
			consoleObservableLogger.debug('<<< Exiting _updateGaze()');
			return;
		}

		const bounds = this._button.element.getBoundingClientRect();
		consoleObservableLogger.debug(`_updateGaze(): bounds → ${bounds}`);
		const facingDirection = this._facingController.update(this._cursorPosition[0], bounds.left + bounds.width / 2);
		consoleObservableLogger.debug(`_updateGaze(): facingDirection → ${facingDirection}`);
		if (this._button.element.dataset.facing !== facingDirection) {
			this._button.element.dataset.facing = facingDirection;
			this._recordDirectionChange(facingDirection);
		}
		const [x, y] = getChatPetGazeDirection(
			this._cursorPosition[0],
			this._cursorPosition[1],
			bounds.left + bounds.width / 2,
			bounds.top + bounds.height / 2,
		);
		for (const pupil of this._pupils) {
			pupil.style.transform = `translate(${x * 2}px, ${y * 2}px)`;
		}
	}

	private _snapFacingToCursor(): void {
		if (!this._cursorPosition) {
			consoleObservableLogger.debug('>>> Entering _snapFacingToCursor()');
			return;
		}

		const bounds = this._button.element.getBoundingClientRect();
		this._setFacingDirection(this._facingController.snapToCursor(this._cursorPosition[0], bounds.left + bounds.width / 2));
		consoleObservableLogger.debug(`_snapFacingToCursor(): bounds → ${bounds}`);
	}

	private _setFacingDirection(direction: ChatPetFacingDirection): void {
		consoleObservableLogger.debug(`>>> Entering _setFacingDirection(direction=${direction})`);
		this._facingController.setDirection(direction);
		this._button.element.dataset.facing = direction;
		consoleObservableLogger.debug(`<<< Exiting _setFacingDirection(direction=${direction})`);
	}

	private _recordDirectionChange(direction: ChatPetFacingDirection): boolean {
		if (!this._enabled || this._isDead.get() || this.chatPetService.onTheRun.get() || this._transientState.get() === 'dizzy') {
			consoleObservableLogger.debug(`>>> Entering _recordDirectionChange(direction=${direction})`);
			consoleObservableLogger.debug(`<<< Exiting _recordDirectionChange(direction=${direction})`);
			return false;
		}
		if (!this._directionChangeController.record(direction, dom.getWindow(this._button.element).performance.now())) {
			return false;
		}

		this._setFacingDirection(direction);
		this._showTransientState('dizzy', false);
		status(localize('chatPet.dizzy', "The VS Code pet got dizzy"));
		return true;
	}

	private _startEnableAnimation(): void {
		this._button.element.classList.remove('hidden', 'exiting', 'entering');
		this._button.element.tabIndex = 0;
		this._restoreHorizontalPosition();
		this._button.element.getBoundingClientRect();
		this._gazeScheduler.schedule();
		if (!this._motionReduced) {
			consoleObservableLogger.debug('>>> Entering _startEnableAnimation()');
			this._button.element.classList.add('entering');
			consoleObservableLogger.debug('<<< Exiting _startEnableAnimation()');
		}
	}

	private _restoreHorizontalPosition(): void {
		const bounds = this._getHorizontalBounds();
		consoleObservableLogger.debug(`_restoreHorizontalPosition(): bounds → ${bounds}`);
		consoleObservableLogger.debug('>>> Entering _restoreHorizontalPosition()');
		if (!bounds) {
			return;
		}
		const relativePosition = this.chatPetService.horizontalPosition.get();
		consoleObservableLogger.debug(`_restoreHorizontalPosition(): relativePosition → ${relativePosition}`);
		this._button.element.style.left = `${getChatPetRestoredHorizontalPosition(relativePosition, bounds.minimumLeft, bounds.maximumLeft)}px`;
		this._button.element.style.right = 'auto';
		this._positionInitialized = true;
		this._hasCustomPosition = relativePosition !== undefined;
		consoleObservableLogger.debug(`_restoreHorizontalPosition(): this._positionInitialized → ${this._positionInitialized}`);
		this._updateSpeechBubblePosition();
		consoleObservableLogger.debug('<<< Exiting _restoreHorizontalPosition()');
	}

	private _startDisableAnimation(): void {
		this._blinkController.setEnabled(false);
		if (this._button.element.classList.contains('throwing')) {
			consoleObservableLogger.debug('>>> Entering _startDisableAnimation()');
			consoleObservableLogger.debug('<<< Exiting _startDisableAnimation()');
			this._finishThrow(false);
		}
		this._button.element.tabIndex = -1;
		this._button.element.classList.remove('entering');
		if (this._motionReduced || this._button.element.classList.contains('hidden')) {
			this._finishDisable();
			return;
		}
		this._button.element.classList.add('exiting');
	}

	private _finishDisable(): void {
		if (this._button.element.classList.contains('throwing')) {
			consoleObservableLogger.debug('>>> Entering _finishDisable()');
			consoleObservableLogger.debug('<<< Exiting _finishDisable()');
			this._finishThrow(false);
		}
		if (this._button.element.classList.contains('falling')) {
			this._finishFall(false);
		}
		this._hopController.cancel();
		if (this._isDragging.get()) {
			this._isDragging.set(false, undefined);
		}
		this._throwAnimation.clear();
		this._throwGeometryDirty = false;
		this._button.element.style.transform = '';
		consoleObservableLogger.debug(`_finishDisable(): this._throwGeometryDirty → ${this._throwGeometryDirty}`);
		this._button.element.classList.remove('entering', 'exiting', 'falling', 'throwing', 'dragging', 'resisting', 'soft-resisting');
		this._button.element.style.transitionDuration = '';
		this._button.element.classList.add('hidden');
		this._respawnEffectScheduler.cancel();
		this._respawnFallScheduler.cancel();
		this._respawnAnimation.clear();
		this._respawnEffect.container.classList.add('hidden');
		this._respawnPhase = 'none';
		this._respawnPosition = undefined;
		this._spriteAnimation.clear();
		consoleObservableLogger.debug(`_finishDisable(): this._respawnPhase → ${this._respawnPhase}`);
		this._speechAnimation.clear();
		this._speechBubble.container.classList.add('hidden');
		consoleObservableLogger.debug(`_finishDisable(): this._respawnPosition → ${this._respawnPosition}`);
		this._speechBubble.image.removeAttribute('src');
		this._pendingSprite = undefined;
		this._pendingSource = undefined;
		consoleObservableLogger.debug(`_finishDisable(): this._pendingSprite → ${this._pendingSprite}`);
		this._pendingState = undefined;
		this._activeSprite = undefined;
		consoleObservableLogger.debug(`_finishDisable(): this._pendingSource → ${this._pendingSource}`);
		this._renderedState = undefined;
		this._directionChangeController.reset();
		consoleObservableLogger.debug(`_finishDisable(): this._pendingState → ${this._pendingState}`);
		for (const sprite of this._sprites) {
			sprite.container.classList.add('hidden');
			consoleObservableLogger.debug(`_finishDisable(): this._activeSprite → ${this._activeSprite}`);
			consoleObservableLogger.debug(`_finishDisable(): this._renderedState → ${this._renderedState}`);
			sprite.image.removeAttribute('src');
		}
	}

	private _showTransientState(state: ChatPetState, snapFacingToCursor = true): void {
		if (!this.chatPetService.enabled.get()) {
			consoleObservableLogger.debug(`>>> Entering _showTransientState(state=${state},snapFacingToCursor=${snapFacingToCursor})`);
			consoleObservableLogger.debug(`<<< Exiting _showTransientState(state=${state},snapFacingToCursor=${snapFacingToCursor})`);
			return;
		}

		if (snapFacingToCursor) {
			this._snapFacingToCursor();
		}
		this._wake();
		const renderedState = state === 'yapping' && this._motionReduced ? 'yappingMouthOpen' : state;
		consoleObservableLogger.debug(`_showTransientState(state=${state},snapFacingToCursor=${snapFacingToCursor}): renderedState → ${renderedState}`);
		this._transientState.set(renderedState, undefined);
		if (renderedState === 'yappingMouthOpen' || renderedState === 'yapping') {
			this._transientScheduler.cancel();
		} else {
			this._transientScheduler.schedule(getTransientStateDuration(renderedState));
		}
		if (!this._isDragging.get() && this._transientState.get() === renderedState) {
			this._renderState(renderedState, true);
		}
	}

	private _trySearch(): void {
		if (!this._enabled || !this.chatPetService.onTheRun.get()) {
			consoleObservableLogger.debug('>>> Entering _trySearch()');
			consoleObservableLogger.debug('<<< Exiting _trySearch()');
			return;
		}
		if (this._motionReduced) {
			this._searchScheduler.schedule();
			return;
		}
		this._transientState.set('searching', undefined);
		this._renderState('searching', true);
		this._searchScheduler.schedule();
	}

	private _wake(): void {
		const wasSleeping = this._idleExpired.get() || this._renderedState === 'sleep';
		this._idleExpired.set(false, undefined);
		if (this._busy) {
			consoleObservableLogger.debug('>>> Entering _wake()');
			consoleObservableLogger.debug('<<< Exiting _wake()');
			this._idleScheduler.cancel();
		} else {
			this._idleScheduler.schedule();
		}
		if (wasSleeping) {
			this._beginWakeAnimation();
		}
	}

	private _beginWakeAnimation(): ChatPetState | undefined {
		if (this._motionReduced) {
			consoleObservableLogger.debug('>>> Entering _beginWakeAnimation()');
			consoleObservableLogger.debug('<<< Exiting _beginWakeAnimation()');
			return undefined;
		}

		this._transientState.set('waking', undefined);
		this._transientScheduler.schedule(WAKE_STATE_DURATION);
		return 'waking';
	}

	private _renderState(state: ChatPetState, restart = false, useStaticSprite = false): void {
		if (state !== 'idle' || useStaticSprite) {
			consoleObservableLogger.debug(`>>> Entering _renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite})`);
			consoleObservableLogger.debug(`<<< Exiting _renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite})`);
			this._facingController.setState(state, useStaticSprite);
		}
		const sources = getSpriteSources(this._variant)[state];
		consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): sources → ${sources}`);
		const source = this._motionReduced || useStaticSprite ? sources.reducedMotion : sources.animated;
		if (!restart && this._activeSprite && isChatPetImageSource(this._activeSprite.image, source.url)) {
			this._pendingSprite = undefined;
			this._pendingSource = undefined;
			consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): this._pendingSprite → ${this._pendingSprite}`);
			this._pendingState = undefined;
			this._button.element.dataset.state = state;
			consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): this._pendingSource → ${this._pendingSource}`);
			this._renderedState = state;
			this._setRenderedFacingState(state, useStaticSprite);
			consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): this._pendingState → ${this._pendingState}`);
			this._updateEyes(state);
			this._updateSpeechBubble(state, restart);
			consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): this._renderedState → ${this._renderedState}`);
			return;
		}

		const sprite = this._sprites.find(candidate => candidate !== this._activeSprite);
		consoleObservableLogger.debug(`_renderState(state=${state},restart=${restart},useStaticSprite=${useStaticSprite}): sprite → ${sprite}`);
		if (!sprite) {
			return;
		}

		this._pendingSprite = sprite;
		this._pendingSource = source;
		this._pendingState = state;
		sprite.image.removeAttribute('src');
		sprite.image.src = source.url;
	}

	private _onImageLoad(sprite: ChatPetSpriteElement): void {
		if (sprite !== this._pendingSprite || this._pendingSource === undefined || !isChatPetImageSource(sprite.image, this._pendingSource.url) || this._pendingState === undefined) {
			consoleObservableLogger.debug(`>>> Entering _onImageLoad(sprite=${sprite})`);
			return;
		}

		this._spriteAnimation.clear();
		this._activeSprite?.container.classList.add('hidden');
		sprite.container.classList.remove('hidden');
		this._activeSprite = sprite;
		const state = this._pendingState;
		this._startSpriteAnimation(
			this._pendingSource,
			sprite,
			this._spriteAnimation,
			() => this._onSpriteAnimationComplete(sprite, state),
			false,
			frameIndex => {
				if (sprite === this._activeSprite) {
					consoleObservableLogger.debug(`_onImageLoad(sprite=${sprite}): this._activeSprite → ${this._activeSprite}`);
					this._updateEyes(state, frameIndex);
				}
			}
		);
		this._button.element.dataset.state = state;
		this._renderedState = state;
		this._setRenderedFacingState(state, this._isDragging.get());
		consoleObservableLogger.debug(`_onImageLoad(sprite=${sprite}): this._renderedState → ${this._renderedState}`);
		this._updateEyes(state);
		this._updateSpeechBubble(state, true);
		this._pendingSprite = undefined;
		this._pendingSource = undefined;
		consoleObservableLogger.debug(`_onImageLoad(sprite=${sprite}): this._pendingSprite → ${this._pendingSprite}`);
		this._pendingState = undefined;
		this._restartEyeAnimation();
	}

	private _setRenderedFacingState(state: ChatPetState, isDragging: boolean): void {
		this._facingController.setState(state, isDragging);
		if (!isDragging && doesChatPetStateTrackCursor(state)) {
			consoleObservableLogger.debug(`>>> Entering _setRenderedFacingState(state=${state},isDragging=${isDragging})`);
			this._gazeScheduler.schedule();
			consoleObservableLogger.debug(`<<< Exiting _setRenderedFacingState(state=${state},isDragging=${isDragging})`);
		}
	}

	private _updateEyes(state: ChatPetState | undefined, frameIndex?: number): void {
		const tracksCursor = doesChatPetStateTrackCursor(state);
		consoleObservableLogger.debug(`_updateEyes(state=${state},frameIndex=${frameIndex}): tracksCursor → ${tracksCursor}`);
		const blinking = doesChatPetStateBlink(state, frameIndex);
		consoleObservableLogger.debug(`_updateEyes(state=${state},frameIndex=${frameIndex}): blinking → ${blinking}`);
		this._eyes.classList.toggle('tracking', tracksCursor);
		this._eyes.classList.toggle('blinking', blinking);
		this._blinkController.setEnabled(this._enabled && !this._motionReduced && !dom.getWindow(this._eyes).document.hidden && (tracksCursor || blinking));
		if (blinking) {
			consoleObservableLogger.debug(`>>> Entering _updateEyes(state=${state},frameIndex=${frameIndex})`);
			for (const pupil of this._pupils) {
				pupil.style.transform = '';
				consoleObservableLogger.debug(`<<< Exiting _updateEyes(state=${state},frameIndex=${frameIndex})`);
			}
		}
	}

	private _onSpriteAnimationComplete(sprite: ChatPetSpriteElement, state: ChatPetState): void {
		if (sprite !== this._activeSprite) {
			consoleObservableLogger.debug(`>>> Entering _onSpriteAnimationComplete(sprite=${sprite},state=${state})`);
			return;
		}
		if (state === 'jump') {
			this._hopController.onAnimationComplete();
			return;
		}
		if (state !== 'searching' || !this.chatPetService.onTheRun.get()) {
			return;
		}
		this._transientState.set('searchingDown', undefined);
		this._button.element.dataset.state = 'searchingDown';
		this._renderedState = 'searchingDown';
		consoleObservableLogger.debug(`_onSpriteAnimationComplete(sprite=${sprite},state=${state}): this._renderedState → ${this._renderedState}`);
	}

	private _startSpriteAnimation(source: ChatPetSpriteSource, sprite: ChatPetSpriteElement, animationDisposable: MutableDisposable<IDisposable>, onComplete?: () => void, reverse = false, onFrame?: (frameIndex: number) => void): void {
		const { frameDurations } = source;
		const { image, canvas } = sprite;
		const displaySize = sprite === this._speechBubble ? 72 : sprite === this._respawnEffect ? this._getDisplaySize() : 48;
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): displaySize → ${displaySize}`);
		const frameHeight = source.frameHeight ?? CHAT_PET_SOURCE_SIZE;
		const displayScale = displaySize / CHAT_PET_SOURCE_SIZE;
		const displayWidth = source.frameWidth * displayScale;
		const displayHeight = frameHeight * displayScale;
		sprite.container.style.width = `${displayWidth}px`;
		sprite.container.style.height = `${displayHeight}px`;
		canvas.width = source.frameWidth;
		canvas.height = frameHeight;
		canvas.style.width = `${displayWidth}px`;
		canvas.style.height = `${displayHeight}px`;
		const context = canvas.getContext('2d');
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): context → ${context}`);
		if (!context) {
			return;
		}
		context.imageSmoothingEnabled = false;
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): context.imageSmoothingEnabled → ${context.imageSmoothingEnabled}`);
		const drawFrame = (frameIndex: number) => {
			consoleObservableLogger.debug(`>>> Entering drawFrame(frameIndex=${frameIndex})`);
			context.clearRect(0, 0, source.frameWidth, frameHeight);
			const sourceX = frameIndex * source.frameWidth;
			if (source.fixedOrientationDecorations !== undefined && this._facingController.direction === 'left') {
				context.clearRect(0, 0, source.frameWidth, frameHeight);
				context.save();
				context.translate(source.frameWidth, 0);
				context.scale(-1, 1);
				context.drawImage(
					image,
					sourceX,
					0,
					source.frameWidth,
					frameHeight,
					0,
					0,
					source.frameWidth,
					frameHeight
				);
				context.restore();
				for (let decorationIndex = 0; decorationIndex < source.fixedOrientationDecorations.length; decorationIndex++) {
					const decoration = source.fixedOrientationDecorations[decorationIndex];
					const currentBounds = decoration.frameBounds[frameIndex];
					const canonicalBounds = decoration.frameBounds[decoration.sourceFrame];
					const [currentLeft, currentTop, currentRight, currentBottom] = currentBounds;
					const [canonicalLeft, canonicalTop, canonicalRight, canonicalBottom] = canonicalBounds;
					const canonicalWidth = canonicalRight - canonicalLeft;
					const canonicalHeight = canonicalBottom - canonicalTop;
					context.clearRect(source.frameWidth - currentRight, currentTop, currentRight - currentLeft, currentBottom - currentTop);
					context.drawImage(
						image,
						decoration.sourceFrame * source.frameWidth + canonicalLeft,
						canonicalTop,
						canonicalWidth,
						canonicalHeight,
						source.frameWidth - currentLeft - canonicalWidth,
						currentTop,
						canonicalWidth,
						canonicalHeight
					);
				}
				onFrame?.(frameIndex);
				return;
			}
			context.drawImage(
				image,
				sourceX,
				0,
				source.frameWidth,
				frameHeight,
				0,
				0,
				source.frameWidth,
				frameHeight
			);
			onFrame?.(frameIndex);
			consoleObservableLogger.debug(`<<< Exiting drawFrame(frameIndex=${frameIndex})`);
		};
		const initialFrameIndex = reverse && frameDurations.length > 0 ? frameDurations.length - 1 : 0;
		drawFrame(initialFrameIndex);
		if (frameDurations.length < 2) {
			return;
		}

		const targetWindow = dom.getWindow(canvas);
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): targetWindow → ${targetWindow}`);
		const startTime = targetWindow.performance.now();
		let currentFrame = 0;
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): currentFrame → ${currentFrame}`);
		let frameTimer: number | undefined;
		const animationDisposables = new DisposableStore();
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): animationDisposables → ${animationDisposables}`);
		const clearFrameTimer = () => {
			consoleObservableLogger.debug('>>> Entering clearFrameTimer()');
			if (frameTimer !== undefined) {
				targetWindow.clearTimeout(frameTimer);
				frameTimer = undefined;
				consoleObservableLogger.debug('<<< Exiting clearFrameTimer()');
			}
		};
		const scheduleFrame = (delay: number) => {
			clearFrameTimer();
			if (!targetWindow.document.hidden) {
				frameTimer = targetWindow.setTimeout(updateFrame, Math.max(1, Math.ceil(delay)));
			}
		};
		const updateFrame = () => {
			frameTimer = undefined;
			const frame = getChatPetAnimationFrame(frameDurations, targetWindow.performance.now() - startTime, source.iterations, reverse);
			if (frame.complete) {
				drawFrame(frame.frameIndex);
				animationDisposables.dispose();
				onComplete?.();
				return;
			}
			if (frame.frameIndex !== currentFrame) {
				currentFrame = frame.frameIndex;
				drawFrame(frame.frameIndex);
			}
			scheduleFrame(frame.nextFrameDelay);
			consoleObservableLogger.debug(`updateFrame(): frame → ${frame}`);
		};
		animationDisposables.add(dom.addDisposableListener(targetWindow.document, 'visibilitychange', () => {
			clearFrameTimer();
			if (!targetWindow.document.hidden) {
				updateFrame();
			}
		}));
		animationDisposables.add(toDisposable(clearFrameTimer));
		scheduleFrame(frameDurations[initialFrameIndex]);
		animationDisposable.value = animationDisposables;
		consoleObservableLogger.debug(`_startSpriteAnimation(source=${source},sprite=${sprite},animationDisposable=${animationDisposable},onComplete=${onComplete},reverse=${reverse},onFrame=${onFrame}): animationDisposable.value → ${animationDisposable.value}`);
	}

	private _updateSpeechBubble(state: ChatPetState | undefined, restart = false): void {
		this._updateSpeechBubblePosition();
		const visible = doesChatPetStateSpeak(state);
		consoleObservableLogger.debug(`_updateSpeechBubble(state=${state},restart=${restart}): visible → ${visible}`);
		this._speechBubble.container.classList.toggle('hidden', !visible);
		if (!visible) {
			consoleObservableLogger.debug(`>>> Entering _updateSpeechBubble(state=${state},restart=${restart})`);
			this._speechAnimation.clear();
			return;
		}

		const sources = getSpeechSpriteSources(this._variant);
		consoleObservableLogger.debug(`_updateSpeechBubble(state=${state},restart=${restart}): sources → ${sources}`);
		const source = this._motionReduced ? sources.reducedMotion : sources.animated;
		if (!isChatPetImageSource(this._speechBubble.image, source.url)) {
			this._speechAnimation.clear();
			this._speechBubble.image.removeAttribute('src');
			this._speechBubble.image.src = source.url;
			return;
		}
		if (restart && this._speechBubble.image.complete && this._speechBubble.image.naturalWidth > 0) {
			this._speechAnimation.clear();
			this._startSpriteAnimation(source, this._speechBubble, this._speechAnimation);
		}
	}

	private _restartEyeAnimation(): void {
		this._eyes.classList.remove('animated');
		this._eyes.getBoundingClientRect();
		if (!this._motionReduced) {
			consoleObservableLogger.debug('>>> Entering _restartEyeAnimation()');
			this._eyes.classList.add('animated');
			consoleObservableLogger.debug('<<< Exiting _restartEyeAnimation()');
		}
	}
}
