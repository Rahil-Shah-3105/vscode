/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hide, show } from '../../dom.js';
import { getProgressAccessibilitySignalScheduler } from './progressAccessibilitySignal.js';
import { RunOnceScheduler } from '../../../common/async.js';
import { Disposable, IDisposable, MutableDisposable } from '../../../common/lifecycle.js';
import { isNumber } from '../../../common/types.js';
import { localize } from '../../../../nls.js';
import './progressbar.css';
consoleObservableLogger = new ConsoleObservableLogger();

const CSS_DONE = 'done';
const CSS_ACTIVE = 'active';
const CSS_INFINITE = 'infinite';
const CSS_INFINITE_LONG_RUNNING = 'infinite-long-running';
const CSS_DISCRETE = 'discrete';
const NLS_PROGRESS_LABEL = localize('progress', "Progress");

export interface IProgressBarOptions extends IProgressBarStyles {
	ariaLabel?: string;
}

export interface IProgressBarStyles {
	progressBarBackground: string | undefined;
}

export const unthemedProgressBarOptions: IProgressBarOptions = {
	progressBarBackground: undefined
};

/**
 * A progress bar with support for infinite or discrete progress.
 */
export class ProgressBar extends Disposable {

	/**
	 * After a certain time of showing the progress bar, switch
	 * to long-running mode and throttle animations to reduce
	 * the pressure on the GPU process.
	 *
	 * https://github.com/microsoft/vscode/issues/97900
	 * https://github.com/microsoft/vscode/issues/138396
	 */
	private static readonly LONG_RUNNING_INFINITE_THRESHOLD = 10000;

	private static readonly PROGRESS_SIGNAL_DEFAULT_DELAY = 3000;

	private workedVal: number;
	private element!: HTMLElement;
	private bit!: HTMLElement;
	private totalWork: number | undefined;
	private showDelayedScheduler: RunOnceScheduler;
	private longRunningScheduler: RunOnceScheduler;
	private readonly progressSignal = this._register(new MutableDisposable<IDisposable>());

	constructor(container: HTMLElement, options?: IProgressBarOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},options=${options})`);

		this.workedVal = 0;

		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.workedVal → ${this.workedVal}`);
		this.showDelayedScheduler = this._register(new RunOnceScheduler(() => show(this.element), 0));
		this.longRunningScheduler = this._register(new RunOnceScheduler(() => this.infiniteLongRunning(), ProgressBar.LONG_RUNNING_INFINITE_THRESHOLD));

		this.create(container, options);
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},options=${options})`);
	}

	private create(container: HTMLElement, options?: IProgressBarOptions): void {
		consoleObservableLogger.debug(`>>> Entering create(container=${container},options=${options})`);
		this.element = document.createElement('div');
		this.element.classList.add('monaco-progress-container');
		this.element.setAttribute('role', 'progressbar');
		this.element.setAttribute('aria-valuemin', '0');
		this.element.setAttribute('aria-label', options?.ariaLabel && options.ariaLabel.trim() ? options.ariaLabel : NLS_PROGRESS_LABEL);
		container.appendChild(this.element);

		this.bit = document.createElement('div');
		this.bit.classList.add('progress-bit');
		this.bit.style.backgroundColor = options?.progressBarBackground || '#0E70C0';
		this.element.appendChild(this.bit);
		consoleObservableLogger.debug(`<<< Exiting create(container=${container},options=${options})`);
		consoleObservableLogger.debug(`>>> Entering show(delay=${delay})`);
		consoleObservableLogger.debug(`<<< Exiting show(delay=${delay})`);
	}

	private off(): void {
		consoleObservableLogger.debug('>>> Entering off()');
		this.bit.style.width = 'inherit';
		this.bit.style.opacity = '1';
		this.element.classList.remove(CSS_ACTIVE, CSS_INFINITE, CSS_INFINITE_LONG_RUNNING, CSS_DISCRETE);

		this.workedVal = 0;
		this.totalWork = undefined;
		consoleObservableLogger.debug(`off(): this.workedVal → ${this.workedVal}`);

		this.longRunningScheduler.cancel();
		consoleObservableLogger.debug(`off(): this.totalWork → ${this.totalWork}`);
		this.progressSignal.clear();
		consoleObservableLogger.debug('<<< Exiting off()');
	}

	/**
	 * Indicates to the progress bar that all work is done.
	 */
	done(): ProgressBar {
		consoleObservableLogger.debug('>>> Entering done()');
		consoleObservableLogger.debug('<<< Exiting done()');
		return this.doDone(true);
	}

	/**
	 * Stops the progressbar from showing any progress instantly without fading out.
	 */
	stop(): ProgressBar {
		consoleObservableLogger.debug('>>> Entering stop()');
		consoleObservableLogger.debug('<<< Exiting stop()');
		return this.doDone(false);
	}

	private doDone(delayed: boolean): ProgressBar {
		this.element.classList.add(CSS_DONE);

		// discrete: let it grow to 100% width and hide afterwards
		if (!this.element.classList.contains(CSS_INFINITE)) {
			consoleObservableLogger.debug(`>>> Entering doDone(delayed=${delayed})`);
			this.bit.style.width = 'inherit';

			if (delayed) {
				setTimeout(() => this.off(), 200);
			} else {
				this.off();
			consoleObservableLogger.debug(`<<< Exiting doDone(delayed=${delayed})`);
			}
		}

		// infinite: let it fade out and hide afterwards
		else {
			this.bit.style.opacity = '0';
			if (delayed) {
				setTimeout(() => this.off(), 200);
			} else {
				this.off();
			}
		}

		return this;
	}

	/**
	 * Use this mode to indicate progress that has no total number of work units.
	 */
	infinite(): ProgressBar {
		consoleObservableLogger.debug('>>> Entering infinite()');
		this.bit.style.width = '2%';
		this.bit.style.opacity = '1';

		this.element.classList.remove(CSS_DISCRETE, CSS_DONE, CSS_INFINITE_LONG_RUNNING);
		this.element.classList.add(CSS_ACTIVE, CSS_INFINITE);

		this.longRunningScheduler.schedule();

		consoleObservableLogger.debug('<<< Exiting infinite()');
		return this;
	}

	private infiniteLongRunning(): void {
		consoleObservableLogger.debug('>>> Entering infiniteLongRunning()');
		this.element.classList.add(CSS_INFINITE_LONG_RUNNING);
		consoleObservableLogger.debug('<<< Exiting infiniteLongRunning()');
	}

	/**
	 * Tells the progress bar the total number of work. Use in combination with workedVal() to let
	 * the progress bar show the actual progress based on the work that is done.
	 */
	total(value: number): ProgressBar {
		consoleObservableLogger.debug(`>>> Entering total(value=${value})`);
		this.workedVal = 0;
		this.totalWork = value;
		this.element.setAttribute('aria-valuemax', value.toString());
		consoleObservableLogger.debug(`total(value=${value}): this.workedVal → ${this.workedVal}`);

		consoleObservableLogger.debug(`total(value=${value}): this.totalWork → ${this.totalWork}`);
		return this;
	}

	/**
	 * Finds out if this progress bar is configured with total work
	 */
	hasTotal(): boolean {
		consoleObservableLogger.debug('>>> Entering hasTotal()');
		consoleObservableLogger.debug('<<< Exiting hasTotal()');
		return isNumber(this.totalWork);
	}

	/**
	 * Tells the progress bar that an increment of work has been completed.
	 */
	worked(value: number): ProgressBar {
		consoleObservableLogger.debug(`>>> Entering worked(value=${value})`);
		value = Math.max(1, Number(value));

		consoleObservableLogger.debug(`worked(value=${value}): value → ${value}`);
		consoleObservableLogger.debug(`<<< Exiting worked(value=${value})`);
		return this.doSetWorked(this.workedVal + value);
	}

	/**
	 * Tells the progress bar the total amount of work (0 to 100) that has been completed.
	 */
	setWorked(value: number): ProgressBar {
		consoleObservableLogger.debug(`>>> Entering setWorked(value=${value})`);
		value = Math.max(1, Number(value));

		consoleObservableLogger.debug(`setWorked(value=${value}): value → ${value}`);
		consoleObservableLogger.debug(`<<< Exiting setWorked(value=${value})`);
		return this.doSetWorked(value);
	}

	private doSetWorked(value: number): ProgressBar {
		consoleObservableLogger.debug(`>>> Entering doSetWorked(value=${value})`);
		const totalWork = this.totalWork || 100;

		this.workedVal = value;
		this.workedVal = Math.min(totalWork, this.workedVal);

		this.element.classList.remove(CSS_INFINITE, CSS_INFINITE_LONG_RUNNING, CSS_DONE);
		consoleObservableLogger.debug(`doSetWorked(value=${value}): this.workedVal → ${this.workedVal}`);
		this.element.classList.add(CSS_ACTIVE, CSS_DISCRETE);
		this.element.setAttribute('aria-valuenow', value.toString());

		this.bit.style.width = 100 * (this.workedVal / (totalWork)) + '%';

		consoleObservableLogger.debug(`<<< Exiting doSetWorked(value=${value})`);
		return this;
	}

	getContainer(): HTMLElement {
		consoleObservableLogger.debug('>>> Entering getContainer()');
		consoleObservableLogger.debug('<<< Exiting getContainer()');
		return this.element;
	}

	show(delay?: number): void {
		this.showDelayedScheduler.cancel();
		this.progressSignal.value = getProgressAccessibilitySignalScheduler(ProgressBar.PROGRESS_SIGNAL_DEFAULT_DELAY);

		if (typeof delay === 'number') {
			consoleObservableLogger.debug(`>>> Entering show(delay=${delay})`);
			this.showDelayedScheduler.schedule(delay);
		} else {
			show(this.element);
			consoleObservableLogger.debug(`<<< Exiting show(delay=${delay})`);
		}
	}

	hide(): void {
		consoleObservableLogger.debug('>>> Entering hide()');
		hide(this.element);

		this.showDelayedScheduler.cancel();
		this.progressSignal.clear();
		consoleObservableLogger.debug('<<< Exiting hide()');
	}
}
