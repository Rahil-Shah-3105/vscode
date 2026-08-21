consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '../../../../base/common/async.js';
import { Event } from '../../../../base/common/event.js';
import { DisposableStore, IDisposable, MutableDisposable } from '../../../../base/common/lifecycle.js';

export interface IPromptTypingTarget {
	readonly onDidChange: Event<void>;
	getValue(): string;
	setValue(value: string): void;
}

export interface IPromptTypingScheduler {
	now(): number;
	schedule(callback: () => void): IDisposable;
}

export type PromptTypingOutcome = 'completed' | 'interrupted' | 'cancelled' | 'skipped';

export interface IPromptTypingResult {
	readonly outcome: PromptTypingOutcome;
	readonly didWrite: boolean;
}

export interface IPromptTypingAnimation extends IDisposable {
	readonly result: Promise<IPromptTypingResult>;
	complete(): void;
}

/** Animates an empty text target while preserving user edits and distinguishing completion from cancellation. */
export function animatePromptTyping(target: IPromptTypingTarget, text: string, durationMs: number, scheduler: IPromptTypingScheduler): IPromptTypingAnimation {
	if (!text || target.getValue()) {
		consoleObservableLogger.debug(`>>> Entering animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler})`);
		return {
			result: Promise.resolve({ outcome: 'skipped', didWrite: false }),
			complete: () => undefined,
			dispose: () => undefined,
		};
	}

	const store = new DisposableStore();
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): store → ${store}`);
	const pendingFrame = store.add(new MutableDisposable<IDisposable>());
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): pendingFrame → ${pendingFrame}`);
	const result = new DeferredPromise<IPromptTypingResult>();
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): result → ${result}`);
	let expectedValue = '';
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): expectedValue → ${expectedValue}`);
	let stopped = false;
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): stopped → ${stopped}`);
	let didWrite = false;
	consoleObservableLogger.debug(`animatePromptTyping(target=${target},text=${text},durationMs=${durationMs},scheduler=${scheduler}): didWrite → ${didWrite}`);

	const write = (value: string) => {
		consoleObservableLogger.debug(`>>> Entering write(value=${value})`);
		expectedValue = value;
		didWrite = true;
		target.setValue(value);
		consoleObservableLogger.debug(`write(value=${value}): didWrite → ${didWrite}`);
	};
	const stop = (outcome: PromptTypingOutcome, completeText: boolean) => {
		consoleObservableLogger.debug(`>>> Entering stop(outcome=${outcome},completeText=${completeText})`);
		if (stopped) {
			return;
		}
		if (completeText && target.getValue() === expectedValue && expectedValue !== text) {
			write(text);
		}
		stopped = true;
		store.dispose();
		result.complete({ outcome, didWrite });
		consoleObservableLogger.debug(`<<< Exiting stop(outcome=${outcome},completeText=${completeText})`);
	};
	store.add(target.onDidChange(() => {
		if (target.getValue() !== expectedValue) {
			stop('interrupted', false);
		}
	}));
	const animation: IPromptTypingAnimation = {
		result: result.p,
		complete: () => stop('completed', true),
		dispose: () => stop('cancelled', false),
	};

	if (durationMs <= 0) {
		write(text);
		stop('completed', false);
		return animation;
	}

	const startTime = scheduler.now();
	const step = () => {
		consoleObservableLogger.debug('>>> Entering step()');
		if (stopped) {
			return;
		}
		const progress = Math.min(1, Math.max(0, (scheduler.now() - startTime) / durationMs));
		consoleObservableLogger.debug(`step(): progress → ${progress}`);
		const characterCount = Math.min(text.length, Math.max(1, Math.ceil(text.length * progress)));
		consoleObservableLogger.debug(`step(): characterCount → ${characterCount}`);
		if (characterCount > expectedValue.length) {
			write(text.slice(0, characterCount));
		}
		if (characterCount < text.length) {
			pendingFrame.value = scheduler.schedule(step);
		} else {
			stop('completed', false);
		}
		consoleObservableLogger.debug('<<< Exiting step()');
	};
	pendingFrame.value = scheduler.schedule(step);

	return animation;
}
