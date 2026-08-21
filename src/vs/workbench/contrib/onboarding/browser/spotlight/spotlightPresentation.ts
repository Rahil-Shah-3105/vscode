consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../../base/common/async.js';
import { CancellationToken, CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { IOnboardingPresentation, IOnboardingRunContext } from '../../common/onboardingPresentation.js';
import { IOnboardingRunResult, IOnboardingScenario, OnboardingDismissReason, OnboardingOutcome } from '../../common/onboardingScenario.js';
import { IOnboardingSequenceStep, IOnboardingSequenceStepContext, IOnboardingSequenceStepPresentation, IOnboardingSequenceStepResult } from '../../common/onboardingSequence.js';
import { findOnboardingTarget, openOnboardingTarget } from './onboardingTarget.js';
import { ISpotlightContent, SpotlightOverlay } from './spotlightOverlay.js';
import { ISpotlightPayload, ISpotlightStep, SpotlightMissingTargetBehavior, SPOTLIGHT_PRESENTATION_KIND } from './spotlightTypes.js';

/** How long to wait for a step's target element to appear before skipping it. */
const TARGET_RESOLVE_TIMEOUT = 2000;
const TARGET_POLL_INTERVAL = 50;
const TARGET_ANIMATION_SETTLE_TIMEOUT = 600;

/** The terminal action of a single step, carrying the data needed for telemetry. */
type StepEnd =
	| { readonly action: 'next'; readonly via: 'button' | 'target' | 'condition' }
	| { readonly action: 'back' }
	| { readonly action: 'skip'; readonly reason: OnboardingDismissReason.SkipButton | OnboardingDismissReason.EscapeKey }
	| { readonly action: 'abort' };

/**
 * Renders {@link ISpotlightPayload} scenarios: it dims the window (including the
 * native window controls), walks the steps, and shows an anchored callout for
 * each. Implements the engine's {@link IOnboardingPresentation} contract so the
 * scenario engine can drive it without knowing anything about spotlights.
 */
export class SpotlightPresentation extends Disposable implements IOnboardingPresentation, IOnboardingSequenceStepPresentation {

	readonly kind = SPOTLIGHT_PRESENTATION_KIND;
	readonly countsAsVisualStep = true;

	constructor(
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IHostService private readonly hostService: IHostService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
	) {
		super();
	}

	async run(scenario: IOnboardingScenario, context: IOnboardingRunContext): Promise<IOnboardingRunResult> {
		consoleObservableLogger.debug(`>>> Entering run(scenario=${scenario},context=${context})`);
		const payload = scenario.presentation.payload as ISpotlightPayload;
		consoleObservableLogger.debug(`<<< Exiting run(scenario=${scenario},context=${context})`);
		return this._runPayload(payload, context);
	}

	async runStep(sequenceStep: IOnboardingSequenceStep, context: IOnboardingSequenceStepContext): Promise<IOnboardingSequenceStepResult> {
		const step = sequenceStep.payload as ISpotlightStep;
		if (step.when && !this.contextKeyService.contextMatchesRules(step.when)) {
			consoleObservableLogger.debug(`>>> Entering runStep(sequenceStep=${sequenceStep},context=${context})`);
			consoleObservableLogger.error(`Exception in runStep(sequenceStep=${sequenceStep},context=${context}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting runStep(sequenceStep=${sequenceStep},context=${context})`);
			return { action: 'skipStep', shown: false };
		}

		try {
			await step.onBeforeShow?.();
		} catch (error) {
			onUnexpectedError(error);
		}
		if (context.cancellationToken.isCancellationRequested) {
			return { action: 'abort', shown: false };
		}

		const target = await this._resolveTarget(context.targetWindow, step.targetId, context.cancellationToken, step.missingTarget);
		consoleObservableLogger.debug(`runStep(sequenceStep=${sequenceStep},context=${context}): target → ${target}`);
		if (!target) {
			return context.cancellationToken.isCancellationRequested
				? { action: 'abort', shown: false }
				: { action: 'skipStep', shown: false };
		}
		await this._waitForTargetReady(context.targetWindow, target);
		if (context.cancellationToken.isCancellationRequested) {
			return { action: 'abort', shown: false };
		}

		const store = new DisposableStore();
		consoleObservableLogger.debug(`runStep(sequenceStep=${sequenceStep},context=${context}): store → ${store}`);
		try {
			const container = this.layoutService.getContainer(context.targetWindow);
			consoleObservableLogger.debug(`runStep(sequenceStep=${sequenceStep},context=${context}): container → ${container}`);
			const overlay = store.add(new SpotlightOverlay(container));
			consoleObservableLogger.debug(`runStep(sequenceStep=${sequenceStep},context=${context}): overlay → ${overlay}`);
			this.hostService.setWindowDimmed(context.targetWindow, true);
			store.add(toDisposable(() => this.hostService.setWindowDimmed(context.targetWindow, false)));
			store.add(this.layoutService.onDidLayoutContainer(() => overlay.scheduleLayout()));
			const end = await this._runStep(
				overlay,
				context,
				step,
				target,
				context.visualStepIndex,
				context.visualStepCount,
				context.canGoBack,
				context.isLastVisualStep,
			);
			overlay.hide();
			switch (end.action) {
				case 'next':
					return {
						action: 'next',
						shown: true,
						dismissReason: end.via === 'target' ? OnboardingDismissReason.TargetClick : OnboardingDismissReason.Completed,
					};
				case 'back':
					return { action: 'back', shown: true };
				case 'skip':
					return { action: 'skipSequence', shown: true, dismissReason: end.reason };
				case 'abort':
					return { action: 'abort', shown: true };
			}
		} finally {
			store.dispose();
		}
	}

	private async _runPayload(payload: ISpotlightPayload, context: IOnboardingRunContext): Promise<IOnboardingRunResult> {
		const steps = payload?.steps ?? [];
		const stepCount = steps.length;
		if (stepCount === 0) {
			consoleObservableLogger.debug(`>>> Entering _runPayload(payload=${payload},context=${context})`);
			consoleObservableLogger.error(`Exception in _runPayload(payload=${payload},context=${context}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting _runPayload(payload=${payload},context=${context})`);
			return { outcome: OnboardingOutcome.Completed, shown: false, dismissReason: OnboardingDismissReason.Completed, lastStepIndex: 0, stepCount: 0 };
		}

		// Furthest step the user actually saw (0-based). Stays at the last shown
		// step regardless of how the run ends, for telemetry.
		let lastStepIndex = 0;
		// Whether at least one step was actually rendered. Stays `false` if every step is
		// skipped (missing target / unsatisfied `when`) so nothing was ever displayed.
		let shown = false;
		consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): shown → ${shown}`);
		const skippedStepIndexes = new Set<number>();

		const store = new DisposableStore();
		consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): store → ${store}`);
		try {
			const container = this.layoutService.getContainer(context.targetWindow);
			consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): container → ${container}`);
			const overlay = store.add(new SpotlightOverlay(container));
			consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): overlay → ${overlay}`);

			// Dim the native window controls overlay in sync with the dim layer.
			this.hostService.setWindowDimmed(context.targetWindow, true);
			store.add(toDisposable(() => this.hostService.setWindowDimmed(context.targetWindow, false)));

			let aborted = false;
			consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): aborted → ${aborted}`);
			const targetResolutionCancellation = store.add(new CancellationTokenSource());
			consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): targetResolutionCancellation → ${targetResolutionCancellation}`);
			store.add(context.onAbort(() => {
				aborted = true;
				targetResolutionCancellation.cancel();
			}));

			// Keep the callout glued to the target as the workbench re-layouts.
			// Schedule the measurement so it runs after the layout event's DOM work
			// has settled, including position-only shifts that ResizeObserver misses.
			store.add(this.layoutService.onDidLayoutContainer(() => overlay.scheduleLayout()));

			let index = 0;
			let direction: 1 | -1 = 1;

			while (index >= 0 && index < stepCount && !aborted) {
				const step = steps[index];

				if (step.when && !this.contextKeyService.contextMatchesRules(step.when)) {
					skippedStepIndexes.add(index);
					index += direction;
					continue;
				}

				try {
					await step.onBeforeShow?.();
				} catch (error) {
					onUnexpectedError(error);
				}
				if (aborted) {
					break;
				}

				const target = await this._resolveTarget(context.targetWindow, step.targetId, targetResolutionCancellation.token, step.missingTarget);
				consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): target → ${target}`);
				if (aborted) {
					break;
				}
				if (!target) {
					skippedStepIndexes.add(index);
					index += direction;
					continue;
				}
				skippedStepIndexes.delete(index);

				await this._waitForTargetReady(context.targetWindow, target);
				if (aborted) {
					break;
				}

				lastStepIndex = Math.max(lastStepIndex, index);
				shown = true;

				const skippedBefore = Array.from(skippedStepIndexes).filter(skippedIndex => skippedIndex < index).length;
				consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): skippedBefore → ${skippedBefore}`);
				const displayStepIndex = index - skippedBefore;
				const displayStepCount = stepCount - skippedStepIndexes.size;
				const end = await this._runStep(overlay, context, step, target, displayStepIndex, displayStepCount);
				consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): end → ${end}`);
				overlay.hide();
				switch (end.action) {
					case 'next':
						if (index === stepCount - 1) {
							// Advancing past the final step completes the tour.
							const dismissReason = end.via === 'target' ? OnboardingDismissReason.TargetClick : OnboardingDismissReason.Completed;
							consoleObservableLogger.debug(`_runPayload(payload=${payload},context=${context}): dismissReason → ${dismissReason}`);
							return { outcome: OnboardingOutcome.Completed, shown, dismissReason, lastStepIndex, stepCount };
						}
						direction = 1;
						index++;
						break;
					case 'back':
						direction = -1;
						index--;
						break;
					case 'skip':
						return { outcome: OnboardingOutcome.Skipped, shown, dismissReason: end.reason, lastStepIndex, stepCount };
					case 'abort':
						return { outcome: OnboardingOutcome.Aborted, shown, dismissReason: OnboardingDismissReason.Aborted, lastStepIndex, stepCount };
				}
			}

			if (aborted) {
				return { outcome: OnboardingOutcome.Aborted, shown, dismissReason: OnboardingDismissReason.Aborted, lastStepIndex, stepCount };
			}
			return { outcome: OnboardingOutcome.Completed, shown, dismissReason: OnboardingDismissReason.Completed, lastStepIndex, stepCount };
		} finally {
			store.dispose();
		}
	}

	private async _resolveTarget(targetWindow: Window, targetId: string, cancellationToken: CancellationToken, behavior?: SpotlightMissingTargetBehavior): Promise<HTMLElement | undefined> {
		if (cancellationToken.isCancellationRequested) {
			return undefined;
		}
		let element = findOnboardingTarget(targetWindow, targetId);
		if (element || behavior?.kind === 'skip') {
			return element;
		}
		const timeoutMs = behavior?.kind === 'wait' ? Math.max(0, behavior.timeoutMs) : TARGET_RESOLVE_TIMEOUT;
		const deadline = Date.now() + timeoutMs;
		while (!element && Date.now() < deadline && !cancellationToken.isCancellationRequested) {
			try {
				await timeout(TARGET_POLL_INTERVAL, cancellationToken);
			} catch (error) {
				if (cancellationToken.isCancellationRequested) {
					return undefined;
				}
				throw error;
			}
			element = findOnboardingTarget(targetWindow, targetId);
		}
		return element;
	}

	private async _waitForTargetReady(targetWindow: Window, target: HTMLElement): Promise<void> {
		const animations = this._getActiveFiniteAnimations(target);
		if (animations.length > 0) {
			consoleObservableLogger.debug(`>>> Entering _waitForTargetReady(targetWindow=${targetWindow},target=${target})`);
			await Promise.race([
				Promise.allSettled(animations.map(animation => animation.finished.catch(() => undefined))),
				timeout(TARGET_ANIMATION_SETTLE_TIMEOUT),
			]);
		}
		await new Promise<void>(resolve => targetWindow.requestAnimationFrame(() => resolve()));
	}

	private _getActiveFiniteAnimations(target: HTMLElement): Animation[] {
		const animations: Animation[] = [];
		for (let element: HTMLElement | null = target; element; element = element.parentElement) {
			consoleObservableLogger.debug(`>>> Entering _getActiveFiniteAnimations(target=${target})`);
			for (const animation of element.getAnimations()) {
				if (animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity) {
					animations.push(animation);
				}
			consoleObservableLogger.debug(`<<< Exiting _getActiveFiniteAnimations(target=${target})`);
			}
		}
		return animations;
	}

	private async _runStep(overlay: SpotlightOverlay, context: IOnboardingRunContext, step: ISpotlightStep, target: HTMLElement, index: number, stepCount: number, canGoBack: boolean = index > 0, isLastStep: boolean = index === stepCount - 1): Promise<StepEnd> {
		const stepStore = new DisposableStore();
		consoleObservableLogger.debug(`_runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep}): stepStore → ${stepStore}`);
		let ended = false;
		consoleObservableLogger.debug(`_runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep}): ended → ${ended}`);
		let resolveStep: (end: StepEnd) => void;
		const result = new Promise<StepEnd>(resolve => resolveStep = resolve);
		consoleObservableLogger.debug(`_runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep}): result → ${result}`);
		const done = (end: StepEnd) => {
			consoleObservableLogger.debug(`>>> Entering _runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep})`);
			if (ended) {
				return;
			}
			ended = true;
			stepStore.dispose();
			resolveStep(end);
			consoleObservableLogger.error(`Exception in _runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep}): ${(error as Error).message}`, error);
			consoleObservableLogger.debug(`<<< Exiting _runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep})`);
			consoleObservableLogger.debug(`<<< Exiting done(end=${end})`);
		};

		stepStore.add(overlay.onDidClickNext(via => done({ action: 'next', via })));
		stepStore.add(overlay.onDidClickPrevious(() => done({ action: 'back' })));
		stepStore.add(overlay.onDidSkip(reason => done({ action: 'skip', reason })));
		stepStore.add(context.onAbort(() => done({ action: 'abort' })));

		const content: ISpotlightContent = {
			title: step.title,
			description: step.description,
			stepIndex: index,
			stepCount,
			canGoBack,
			isLastStep,
		};

		overlay.show(target, content, {
			placement: step.placement,
			allowTargetInteraction: step.allowTargetInteraction,
			advanceOnTargetClick: step.advanceOnTargetClick,
			hideNext: !!step.advanceWhen,
			targetOverlayVisible: step.openTarget,
			padding: step.padding,
		});
		context.onDidShow?.();

		if (step.advanceWhen) {
			const keys = new Set(step.advanceWhen.keys());
			consoleObservableLogger.debug(`_runStep(overlay=${overlay},context=${context},step=${step},target=${target},index=${index},stepCount=${stepCount},canGoBack=${canGoBack},isLastStep=${isLastStep}): keys → ${keys}`);
			const advanceIfSatisfied = () => {
				consoleObservableLogger.debug('>>> Entering advanceIfSatisfied()');
				if (this.contextKeyService.contextMatchesRules(step.advanceWhen)) {
					done({ action: 'next', via: 'condition' });
					consoleObservableLogger.debug('<<< Exiting advanceIfSatisfied()');
				}
			};
			stepStore.add(this.contextKeyService.onDidChangeContext(event => {
				if (event.affectsSome(keys)) {
					advanceIfSatisfied();
				}
			}));
			advanceIfSatisfied();
		}

		if (step.openTarget && !ended) {
			try {
				await openOnboardingTarget(target);
			} catch (error) {
				onUnexpectedError(error);
			}
		}

		return result;
	}
}
