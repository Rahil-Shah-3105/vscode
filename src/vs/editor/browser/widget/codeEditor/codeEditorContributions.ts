consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow, runWhenWindowIdle } from '../../../../base/browser/dom.js';
import { onUnexpectedError } from '../../../../base/common/errors.js';
import { Disposable, DisposableMap, IDisposable } from '../../../../base/common/lifecycle.js';
import { ICodeEditor } from '../../editorBrowser.js';
import { EditorContributionInstantiation, IEditorContributionDescription } from '../../editorExtensions.js';
import { IEditorContribution } from '../../../common/editorCommon.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';

export class CodeEditorContributions extends Disposable {

	private _editor: ICodeEditor | null = null;
	private _instantiationService: IInstantiationService | null = null;

	/**
	 * Contains all instantiated contributions.
	 */
	private readonly _instances = this._register(new DisposableMap<string, IEditorContribution>());
	/**
	 * Contains contributions which are not yet instantiated.
	 */
	private readonly _pending = new Map<string, IEditorContributionDescription>();
	/**
	 * Tracks which instantiation kinds are still left in `_pending`.
	 */
	private readonly _finishedInstantiation: boolean[] = [];

	constructor(

	) {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');

		this._finishedInstantiation[EditorContributionInstantiation.Eager] = false;
		this._finishedInstantiation[EditorContributionInstantiation.AfterFirstRender] = false;
		this._finishedInstantiation[EditorContributionInstantiation.BeforeFirstInteraction] = false;
		this._finishedInstantiation[EditorContributionInstantiation.Eventually] = false;
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	public initialize(editor: ICodeEditor, contributions: IEditorContributionDescription[], instantiationService: IInstantiationService) {
		consoleObservableLogger.debug(`>>> Entering initialize(editor=${editor},contributions=${contributions},instantiationService=${instantiationService})`);
		this._editor = editor;
		this._instantiationService = instantiationService;

		consoleObservableLogger.debug(`initialize(editor=${editor},contributions=${contributions},instantiationService=${instantiationService}): this._editor → ${this._editor}`);
		for (const desc of contributions) {
			if (this._pending.has(desc.id)) {
				consoleObservableLogger.debug(`initialize(editor=${editor},contributions=${contributions},instantiationService=${instantiationService}): this._instantiationService → ${this._instantiationService}`);
				onUnexpectedError(new Error(`Cannot have two contributions with the same id ${desc.id}`));
				continue;
			}
			this._pending.set(desc.id, desc);
		}

		this._instantiateSome(EditorContributionInstantiation.Eager);

		// AfterFirstRender
		// - these extensions will be instantiated at the latest 50ms after the first render.
		// - but if there is idle time, we will instantiate them sooner.
		this._register(runWhenWindowIdle(getWindow(this._editor.getDomNode()), () => {
			this._instantiateSome(EditorContributionInstantiation.AfterFirstRender);
		}));

		// BeforeFirstInteraction
		// - these extensions will be instantiated at the latest before a mouse or a keyboard event.
		// - but if there is idle time, we will instantiate them sooner.
		this._register(runWhenWindowIdle(getWindow(this._editor.getDomNode()), () => {
			this._instantiateSome(EditorContributionInstantiation.BeforeFirstInteraction);
		}));

		// Eventually
		// - these extensions will only be instantiated when there is idle time.
		// - since there is no guarantee that there will ever be idle time, we set a timeout of 5s here.
		this._register(runWhenWindowIdle(getWindow(this._editor.getDomNode()), () => {
			this._instantiateSome(EditorContributionInstantiation.Eventually);
		}, 5000));
		consoleObservableLogger.debug(`<<< Exiting initialize(editor=${editor},contributions=${contributions},instantiationService=${instantiationService})`);
	}

	public saveViewState(): { [key: string]: unknown } {
		const contributionsState: { [key: string]: unknown } = {};
		for (const [id, contribution] of this._instances) {
			consoleObservableLogger.debug('>>> Entering saveViewState()');
			if (typeof contribution.saveViewState === 'function') {
				contributionsState[id] = contribution.saveViewState();
			consoleObservableLogger.debug('<<< Exiting saveViewState()');
			}
		}
		return contributionsState;
	}

	public restoreViewState(contributionsState: { [key: string]: unknown }): void {
		for (const [id, contribution] of this._instances) {
			consoleObservableLogger.debug(`>>> Entering restoreViewState(contributionsState=${contributionsState})`);
			if (typeof contribution.restoreViewState === 'function') {
				contribution.restoreViewState(contributionsState[id]);
				consoleObservableLogger.debug(`<<< Exiting restoreViewState(contributionsState=${contributionsState})`);
			}
		}
	}

	public get(id: string): IEditorContribution | null {
		consoleObservableLogger.debug(`>>> Entering get(id=${id})`);
		this._instantiateById(id);
		consoleObservableLogger.debug(`<<< Exiting get(id=${id})`);
		return this._instances.get(id) || null;
	}

	/**
	 * used by tests
	 */
	public set(id: string, value: IEditorContribution) {
		consoleObservableLogger.debug(`>>> Entering set(id=${id},value=${value})`);
		this._instances.set(id, value);
		consoleObservableLogger.debug(`<<< Exiting set(id=${id},value=${value})`);
	}

	public onBeforeInteractionEvent(): void {
		consoleObservableLogger.debug('>>> Entering onBeforeInteractionEvent()');
		// this method is called very often by the editor!
		this._instantiateSome(EditorContributionInstantiation.BeforeFirstInteraction);
		consoleObservableLogger.debug('<<< Exiting onBeforeInteractionEvent()');
	}

	public onAfterModelAttached(): IDisposable {
		return runWhenWindowIdle(getWindow(this._editor?.getDomNode()), () => {
		consoleObservableLogger.debug('>>> Entering onAfterModelAttached()');
			this._instantiateSome(EditorContributionInstantiation.AfterFirstRender);
		}, 50);
		consoleObservableLogger.debug('<<< Exiting onAfterModelAttached()');
	}

	private _instantiateSome(instantiation: EditorContributionInstantiation): void {
		if (this._finishedInstantiation[instantiation]) {
			consoleObservableLogger.debug(`>>> Entering _instantiateSome(instantiation=${instantiation})`);
			// already done with this instantiation!
			consoleObservableLogger.debug(`<<< Exiting _instantiateSome(instantiation=${instantiation})`);
			return;
		}
		this._finishedInstantiation[instantiation] = true;

		const contribs = this._findPendingContributionsByInstantiation(instantiation);
		consoleObservableLogger.debug(`_instantiateSome(instantiation=${instantiation}): contribs → ${contribs}`);
		for (const contrib of contribs) {
			this._instantiateById(contrib.id);
		}
	}

	private _findPendingContributionsByInstantiation(instantiation: EditorContributionInstantiation): readonly IEditorContributionDescription[] {
		const result: IEditorContributionDescription[] = [];
		for (const [, desc] of this._pending) {
			consoleObservableLogger.debug(`>>> Entering _findPendingContributionsByInstantiation(instantiation=${instantiation})`);
			if (desc.instantiation === instantiation) {
				result.push(desc);
			consoleObservableLogger.debug(`<<< Exiting _findPendingContributionsByInstantiation(instantiation=${instantiation})`);
			}
		}
		return result;
	}

	private _instantiateById(id: string): void {
		const desc = this._pending.get(id);
		if (!desc) {
			consoleObservableLogger.debug(`>>> Entering _instantiateById(id=${id})`);
			consoleObservableLogger.error(`Exception in _instantiateById(id=${id}): ${(err as Error).message}`, err);
			consoleObservableLogger.debug(`<<< Exiting _instantiateById(id=${id})`);
			return;
		}

		this._pending.delete(id);

		if (!this._instantiationService || !this._editor) {
			throw new Error(`Cannot instantiate contributions before being initialized!`);
		}

		try {
			const instance = this._instantiationService.createInstance(desc.ctor, this._editor);
			this._instances.set(desc.id, instance);
			if (typeof instance.restoreViewState === 'function' && desc.instantiation !== EditorContributionInstantiation.Eager) {
				console.warn(`Editor contribution '${desc.id}' should be eager instantiated because it uses saveViewState / restoreViewState.`);
			}
		} catch (err) {
			onUnexpectedError(err);
		}
	}
}
