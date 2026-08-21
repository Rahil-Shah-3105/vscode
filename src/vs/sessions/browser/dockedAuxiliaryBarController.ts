consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../base/common/lifecycle.js';
import { ISashEvent, IVerticalSashLayoutProvider, Sash, SashState, Orientation as SashOrientation } from '../../base/browser/ui/sash/sash.js';
import { Part } from '../../workbench/browser/part.js';
import { SESSIONS_LIST_MINIMUM_WIDTH } from './parts/sidebarPart.js';

/** Accessors the controller uses to read/write the docked panel width and query visibility. */
export interface IDockedAuxiliaryBarHost {
	getWidth(): number;
	setWidth(width: number): void;
	/** Whether the editor area (editor or docked aux bar) is visible. */
	isEditorAreaVisible(): boolean;
	/** Whether the editor part itself is visible, excluding the docked aux bar. */
	isEditorVisible(): boolean;
	/** Whether the docked auxiliary bar (detail panel) is visible. */
	isAuxiliaryBarVisible(): boolean;
	/** Hide the docked auxiliary bar via the workbench part-visibility API. */
	hideAuxiliaryBar(): void;
	/** Reserves space on the right of the breadcrumbs and editor pane while tabs remain full-width. */
	setEditorContentRightInset(px: number): void;
	/** Height of the full editor group title, including tabs and the optional header. */
	getTitleHeight(): number;
}

/**
 * Owns the single-pane "docked detail panel" behaviour: reparenting the auxiliary
 * bar into the editor part as an absolutely-positioned overlay on the right (below
 * the editor tab strip), sizing it, insetting the editor content, and the draggable
 * resize sash. Created by the workbench only in single-pane mode; the standard
 * layout never constructs it.
 */
export class DockedAuxiliaryBarController extends Disposable {

	static readonly MIN_WIDTH = 220;
	static readonly EDITOR_MIN_WIDTH = 300;
	static readonly DEFAULT_WIDTH = 300;
	static readonly COLLAPSE_WIDTH = 4;
	static readonly NO_EDITOR_MIN_WIDTH = SESSIONS_LIST_MINIMUM_WIDTH;

	private _docked = false;
	private _sash: Sash | undefined;
	private _sashStartWidth = 0;
	private _sashCollapsed = false;

	constructor(
		private readonly editorPartContainer: HTMLElement,
		private readonly auxiliaryBarPart: Part,
		private readonly host: IDockedAuxiliaryBarHost,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editorPartContainer=${editorPartContainer},auxiliaryBarPart=${auxiliaryBarPart},host=${host})`);
	}

	/**
	 * Position the auxiliary bar inside the editor part's right region so the editor
	 * tab bar spans the full width across the editor content and the detail panel.
	 */
	layout(): void {
		const auxiliaryBarContainer = this.auxiliaryBarPart.getContainer();
		consoleObservableLogger.debug(`layout(): auxiliaryBarContainer → ${auxiliaryBarContainer}`);
		consoleObservableLogger.debug('>>> Entering layout()');
		if (!auxiliaryBarContainer) {
			return;
		}

		// Reparent the auxiliary bar into the editor part once, as an absolutely
		// positioned overlay on the right that moves with the editor part.
		if (!this._docked) {
			this.editorPartContainer.appendChild(auxiliaryBarContainer);
			auxiliaryBarContainer.classList.add('docked-auxiliarybar');
			this._docked = true;
		}

		consoleObservableLogger.debug(`layout(): this._docked → ${this._docked}`);
		if (!this.host.isEditorAreaVisible() || !this.host.isAuxiliaryBarVisible()) {
			auxiliaryBarContainer.style.display = 'none';
			this.host.setEditorContentRightInset(0);
			if (this._sash) {
				this._sash.state = SashState.Disabled;
			}
			return;
		}

		const editorRect = this.editorPartContainer.getBoundingClientRect();
		consoleObservableLogger.debug(`layout(): editorRect → ${editorRect}`);
		const editorContentHidden = !this.host.isEditorVisible();
		consoleObservableLogger.debug(`layout(): editorContentHidden → ${editorContentHidden}`);
		const auxWidth = editorContentHidden ? editorRect.width : DockedAuxiliaryBarController.getEffectiveWidth(this.host.getWidth(), editorRect.width);
		consoleObservableLogger.debug(`layout(): auxWidth → ${auxWidth}`);
		const top = this._getTop();
		consoleObservableLogger.debug(`layout(): top → ${top}`);
		const height = Math.max(0, editorRect.height - top);
		consoleObservableLogger.debug(`layout(): height → ${height}`);

		auxiliaryBarContainer.style.display = '';
		auxiliaryBarContainer.style.position = 'absolute';
		auxiliaryBarContainer.style.right = '0';
		auxiliaryBarContainer.style.top = `${top}px`;
		auxiliaryBarContainer.style.width = `${auxWidth}px`;
		auxiliaryBarContainer.style.height = `${height}px`;

		this.host.setEditorContentRightInset(auxWidth);
		this.auxiliaryBarPart.layout(auxWidth, height, top, editorRect.width - auxWidth);

		this._ensureSash();
		// The real grid sash owns resizing/collapsing when editor content is hidden.
		this._sash!.state = editorContentHidden ? SashState.Disabled : SashState.Enabled;
		this._sash!.layout();
		consoleObservableLogger.debug('<<< Exiting layout()');
	}

	/** Returns the detail width that fits beside the editor content. */
	static getEffectiveWidth(hostWidth: number, editorWidth: number): number {
		const maxWidth = editorWidth - DockedAuxiliaryBarController.EDITOR_MIN_WIDTH;
		// When the editor is too narrow, the detail panel yields instead of enforcing its minimum.
		if (maxWidth < DockedAuxiliaryBarController.MIN_WIDTH) {
			consoleObservableLogger.debug(`>>> Entering getEffectiveWidth(hostWidth=${hostWidth},editorWidth=${editorWidth})`);
		consoleObservableLogger.debug(`<<< Exiting getEffectiveWidth(hostWidth=${hostWidth},editorWidth=${editorWidth})`);
			return Math.max(0, maxWidth);
		}

		return Math.max(DockedAuxiliaryBarController.MIN_WIDTH, Math.min(hostWidth, maxWidth));
	}

	private _ensureSash(): void {
		if (this._sash) {
			consoleObservableLogger.debug('>>> Entering _ensureSash()');
			consoleObservableLogger.debug('<<< Exiting _ensureSash()');
			return;
		}

		const editorPartContainer = this.editorPartContainer;
		const layoutProvider: IVerticalSashLayoutProvider = {
			getVerticalSashLeft: () => {
				const width = editorPartContainer.clientWidth;
				const auxWidth = this.host.isEditorVisible() ? DockedAuxiliaryBarController.getEffectiveWidth(this.host.getWidth(), width) : width;
				consoleObservableLogger.debug(`_ensureSash(): auxWidth → ${auxWidth}`);
				return Math.max(0, width - auxWidth);
			},
			getVerticalSashTop: () => this._getTop(),
			getVerticalSashHeight: () => Math.max(0, editorPartContainer.clientHeight - this._getTop()),
		};

		const sash = this._register(new Sash(editorPartContainer, layoutProvider, { orientation: SashOrientation.VERTICAL }));
		consoleObservableLogger.debug(`_ensureSash(): sash → ${sash}`);
		this._sash = sash;

		this._register(sash.onDidStart(() => {
			consoleObservableLogger.debug(`_ensureSash(): this._sash → ${this._sash}`);
			this._sashStartWidth = this.host.getWidth();
			this._sashCollapsed = false;
		}));
		this._register(sash.onDidChange((e: ISashEvent) => {
			consoleObservableLogger.debug(`_ensureSash(): this._sashCollapsed → ${this._sashCollapsed}`);
			if (this._sashCollapsed) {
				return;
			}
			// Dragging left (currentX < startX) widens the detail panel.
			const delta = e.startX - e.currentX;
			const width = editorPartContainer.clientWidth;
			const requestedWidth = this._sashStartWidth + delta;
			if (requestedWidth < DockedAuxiliaryBarController.COLLAPSE_WIDTH) {
				this._sashCollapsed = true;
				this.host.hideAuxiliaryBar();
				return;
			}
			this.host.setWidth(DockedAuxiliaryBarController.getEffectiveWidth(requestedWidth, width));
			this.layout();
		}));
		this._register(sash.onDidReset(() => {
			this.host.setWidth(DockedAuxiliaryBarController.DEFAULT_WIDTH);
			this.layout();
		}));
	}

	private _getTop(): number {
		consoleObservableLogger.debug('>>> Entering _getTop()');
		consoleObservableLogger.debug('<<< Exiting _getTop()');
		return this.host.getTitleHeight();
	}
}
