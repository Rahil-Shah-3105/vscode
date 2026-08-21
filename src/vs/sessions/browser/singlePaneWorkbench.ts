consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ISerializableView, ISerializedNode, IViewSize, Sizing } from '../../base/browser/ui/grid/grid.js';
import { alert } from '../../base/browser/ui/aria/aria.js';
import { localize } from '../../nls.js';
import { IEditorWillOpenEvent } from '../../workbench/common/editor.js';
import { Parts } from '../../workbench/services/layout/browser/layoutService.js';
import { DockedEditorInput } from '../common/dockedEditorInput.js';
import { DockedAuxiliaryBarController } from './dockedAuxiliaryBarController.js';
import { SinglePaneMainEditorPart } from './parts/singlePaneEditorPart.js';
import { EDITOR_PART_MINIMUM_WIDTH } from './parts/editorPartSizing.js';
import { Workbench } from './workbench.js';

/**
 * Remembers the editor width captured around visibility transitions.
 */
export class DockedEditorSizeMemento {
	/** Editor node size captured when the editor is hidden with the detail still visible. */
	dockedEditorSizeBeforeHide: IViewSize | undefined;
}

/**
 * Single-pane workbench: the auxiliary bar is docked inside the editor part (below
 * a shared tab bar) rather than being its own grid column. The editor part
 * ({@link SinglePaneMainEditorPart}) owns the auxiliary bar and its docked
 * controller; this workbench owns the docked width, the reveal-sync, and the
 * docked size bookkeeping.
 */
export class SinglePaneWorkbench extends Workbench {

	/** Node width past the detail width at which editor content counts as visible. */
	private static readonly _EDITOR_CONTENT_VISIBLE_THRESHOLD = 4;

	private _dockedAuxiliaryBarWidth = DockedAuxiliaryBarController.DEFAULT_WIDTH;
	private _syncingEditorVisibility = false;
	private _editorWidthAfterDetailAutoHide: number | undefined;
	private _restoreEqualSplitOnDetailsHide = false;
	private readonly _memento = new DockedEditorSizeMemento();

	override get isSinglePaneLayoutEnabled(): boolean {
		return true;
	}

	override isEditorPaneVisible(): boolean {
		consoleObservableLogger.debug('>>> Entering isEditorPaneVisible()');
		consoleObservableLogger.debug('<<< Exiting isEditorPaneVisible()');
		return this.workbenchGrid
			? this.workbenchGrid.isViewVisible(this.editorPartView)
			: super.isEditorPaneVisible();
	}

	override toggleSecondarySideBar(): void {
		consoleObservableLogger.debug('>>> Entering toggleSecondarySideBar()');
		const visible = this.toggleSidePane();
		consoleObservableLogger.debug(`toggleSecondarySideBar(): visible → ${visible}`);
		alert(visible
			? localize('sidePaneVisible', "Side pane shown")
			: localize('sidePaneHidden', "Side pane hidden"));
			consoleObservableLogger.debug('<<< Exiting toggleSecondarySideBar()');
	}

	override isSecondarySideBarVisible(): boolean {
		consoleObservableLogger.debug('>>> Entering isSecondarySideBarVisible()');
		consoleObservableLogger.debug('<<< Exiting isSecondarySideBarVisible()');
		return this.isSidePaneVisible();
	}

	protected override readonly _defaultSidePaneState = { editor: true, auxiliaryBar: false };

	/**
	 * A docked-detail editor (Changes/Files) renders its content in the docked
	 * detail panel. While that panel is open and the editor area is closed,
	 * re-activating such an editor (closing a neighbouring tab, or clicking the
	 * tab) must not reveal the editor area. When the detail panel is closed the
	 * base reveal still runs so the content becomes visible.
	 */
	protected override revealEditorOnOpen(e: IEditorWillOpenEvent): void {
		if (!this.isRestored() && !this.partVisibility.editor) {
			consoleObservableLogger.debug(`>>> Entering revealEditorOnOpen(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting revealEditorOnOpen(e=${e})`);
			return;
		}
		if (e.editor instanceof DockedEditorInput && this.partVisibility.auxiliaryBar && !this.partVisibility.editor) {
			return;
		}
		super.revealEditorOnOpen(e);
	}

	override getDockedAuxiliaryBarWidth(): number {
		consoleObservableLogger.debug('>>> Entering getDockedAuxiliaryBarWidth()');
		consoleObservableLogger.debug('<<< Exiting getDockedAuxiliaryBarWidth()');
		return this._dockedAuxiliaryBarWidth;
	}

	override setDockedAuxiliaryBarWidth(width: number): void {
		this._dockedAuxiliaryBarWidth = width;
		if (this.workbenchGrid && this.partVisibility.auxiliaryBar && !this.partVisibility.editor) {
			consoleObservableLogger.debug(`>>> Entering setDockedAuxiliaryBarWidth(width=${width})`);
			this._syncingEditorVisibility = true;
			try {
				consoleObservableLogger.debug(`setDockedAuxiliaryBarWidth(width=${width}): this._dockedAuxiliaryBarWidth → ${this._dockedAuxiliaryBarWidth}`);
				this.workbenchGrid.resizeView(this.editorPartView, {
					width: this._dockedAuxiliaryBarWidth,
					height: this.workbenchGrid.getViewSize(this.editorPartView).height,
				});
			} finally {
				consoleObservableLogger.debug(`setDockedAuxiliaryBarWidth(width=${width}): this._syncingEditorVisibility → ${this._syncingEditorVisibility}`);
				this._syncingEditorVisibility = false;
			}
		}
		this._layoutDockedAuxBar();
	}

	override getPreferredEditorPartWidth(): number | undefined {
		if (!this.partVisibility.editor) {
			consoleObservableLogger.debug('>>> Entering getPreferredEditorPartWidth()');
			consoleObservableLogger.debug('<<< Exiting getPreferredEditorPartWidth()');
			return DockedAuxiliaryBarController.DEFAULT_WIDTH;
		}
		if (!this.partVisibility.auxiliaryBar || !this.workbenchGrid) {
			return undefined;
		}

		const sessionsWidth = this.workbenchGrid.getViewSize(this.sessionsPartView).width;
		consoleObservableLogger.debug(`getPreferredEditorPartWidth(): sessionsWidth → ${sessionsWidth}`);
		const editorNodeWidth = this.workbenchGrid.getViewSize(this.editorPartView).width;
		consoleObservableLogger.debug(`getPreferredEditorPartWidth(): editorNodeWidth → ${editorNodeWidth}`);
		const totalWidth = sessionsWidth + editorNodeWidth;
		this._restoreEqualSplitOnDetailsHide = true;
		consoleObservableLogger.debug(`getPreferredEditorPartWidth(): this._restoreEqualSplitOnDetailsHide → ${this._restoreEqualSplitOnDetailsHide}`);
		return Math.round(this._dockedAuxiliaryBarWidth + (totalWidth - this._dockedAuxiliaryBarWidth) / 2);
	}

	/** Re-layouts the docked auxiliary bar, which the editor part owns. */
	private _layoutDockedAuxBar(): void {
		consoleObservableLogger.debug('>>> Entering _layoutDockedAuxBar()');
		(this.editorGroupService.mainPart as SinglePaneMainEditorPart).layoutDockedAuxiliaryBar();
		consoleObservableLogger.debug('<<< Exiting _layoutDockedAuxBar()');
	}

	protected override _applyLayoutContainerClass(): void {
		consoleObservableLogger.debug('>>> Entering _applyLayoutContainerClass()');
		this.mainContainer.classList.toggle('dock-detail-panel', true);
		consoleObservableLogger.debug('<<< Exiting _applyLayoutContainerClass()');
	}

	protected override _auxiliaryBarLayoutWidth(): number {
		consoleObservableLogger.debug('>>> Entering _auxiliaryBarLayoutWidth()');
		consoleObservableLogger.debug('<<< Exiting _auxiliaryBarLayoutWidth()');
		return this._dockedAuxiliaryBarWidth;
	}

	protected override _auxiliaryBarViewSize(): IViewSize {
		consoleObservableLogger.debug('>>> Entering _auxiliaryBarViewSize()');
		consoleObservableLogger.debug('<<< Exiting _auxiliaryBarViewSize()');
		return { width: this._dockedAuxiliaryBarWidth, height: this._editorPartContainer?.clientHeight ?? 0 };
	}

	protected override _setAuxiliaryBarViewSize(size: IViewSize): void {
		consoleObservableLogger.debug(`>>> Entering _setAuxiliaryBarViewSize(size=${size})`);
		this._dockedAuxiliaryBarWidth = Math.max(DockedAuxiliaryBarController.MIN_WIDTH, size.width);
		this._layoutDockedAuxBar();
		consoleObservableLogger.debug(`<<< Exiting _setAuxiliaryBarViewSize(size=${size})`);
	}

	protected override _resizeAuxiliaryBarBy(deltaWidth: number, _deltaHeight: number): void {
		consoleObservableLogger.debug(`>>> Entering _resizeAuxiliaryBarBy(deltaWidth=${deltaWidth},_deltaHeight=${_deltaHeight})`);
		this._dockedAuxiliaryBarWidth = Math.max(DockedAuxiliaryBarController.MIN_WIDTH, this._dockedAuxiliaryBarWidth + deltaWidth);
		this._layoutDockedAuxBar();
		consoleObservableLogger.debug(`<<< Exiting _resizeAuxiliaryBarBy(deltaWidth=${deltaWidth},_deltaHeight=${_deltaHeight})`);
	}

	protected override _restoreAuxiliaryBarWidth(width: number): void {
		consoleObservableLogger.debug(`>>> Entering _restoreAuxiliaryBarWidth(width=${width})`);
		this._dockedAuxiliaryBarWidth = Math.max(DockedAuxiliaryBarController.MIN_WIDTH, width);
		consoleObservableLogger.debug(`<<< Exiting _restoreAuxiliaryBarWidth(width=${width})`);
	}

	protected override _persistedEditorWidth(editorGridWidth: number | undefined): number | undefined {
		if (typeof editorGridWidth !== 'number') {
			consoleObservableLogger.debug(`>>> Entering _persistedEditorWidth(editorGridWidth=${editorGridWidth})`);
			consoleObservableLogger.debug(`<<< Exiting _persistedEditorWidth(editorGridWidth=${editorGridWidth})`);
			return editorGridWidth;
		}
		// The docked detail panel lives inside the editor grid node only while the
		// detail (auxiliary bar) is visible. Subtract it only in that case so the
		// persisted value is the pure editor-content width — mirroring the grid
		// descriptor, which adds the detail width back only when the detail is
		// visible. Subtracting it unconditionally would shrink an Editor-only
		// session's side pane by the detail width on every reload (compounding).
		const dockedDetailWidth = this.partVisibility.auxiliaryBar ? this._dockedAuxiliaryBarWidth : 0;
		return Math.max(0, editorGridWidth - dockedDetailWidth);
	}

	protected override _persistedGridViewSize(view: ISerializableView, dimension: 'width' | 'height', visible: boolean): number | undefined {
		// The docked auxiliary bar is not a grid view (it lives inside the editor
		// node), so its width comes from the docked layout state, not the grid.
		if (view === this.auxiliaryBarPartView) {
			consoleObservableLogger.debug(`>>> Entering _persistedGridViewSize(view=${view},dimension=${dimension},visible=${visible})`);
		consoleObservableLogger.debug(`<<< Exiting _persistedGridViewSize(view=${view},dimension=${dimension},visible=${visible})`);
			return this._dockedAuxiliaryBarWidth;
		}
		return super._persistedGridViewSize(view, dimension, visible);
	}

	protected override _defaultSideBarSize(policySideBarSize: number): number {
		consoleObservableLogger.debug(`>>> Entering _defaultSideBarSize(policySideBarSize=${policySideBarSize})`);
		consoleObservableLogger.debug(`<<< Exiting _defaultSideBarSize(policySideBarSize=${policySideBarSize})`);
		return Math.min(policySideBarSize, 280);
	}

	protected override _editorNodeSize(effectiveEditorWidth: number, effectiveAuxBarWidth: number): number {
		// The editor part spans the editor + auxiliary bar width (the aux bar is
		// docked inside it, not a grid column) so the editor tab bar spans the full width.
		if (!this.partVisibility.editor && this.partVisibility.auxiliaryBar) {
			consoleObservableLogger.debug(`>>> Entering _editorNodeSize(effectiveEditorWidth=${effectiveEditorWidth},effectiveAuxBarWidth=${effectiveAuxBarWidth})`);
		consoleObservableLogger.debug(`<<< Exiting _editorNodeSize(effectiveEditorWidth=${effectiveEditorWidth},effectiveAuxBarWidth=${effectiveAuxBarWidth})`);
			return this._dockedAuxiliaryBarWidth;
		}
		return effectiveEditorWidth + effectiveAuxBarWidth;
	}

	protected override _editorNodeVisible(editorVisible: boolean, auxBarVisible: boolean): boolean {
		consoleObservableLogger.debug(`>>> Entering _editorNodeVisible(editorVisible=${editorVisible},auxBarVisible=${auxBarVisible})`);
		consoleObservableLogger.debug(`<<< Exiting _editorNodeVisible(editorVisible=${editorVisible},auxBarVisible=${auxBarVisible})`);
		return editorVisible || auxBarVisible;
	}

	protected override _minimumPartWidthForActivation(view: ISerializableView): number {
		if (view === this.editorPartView && this.partVisibility.auxiliaryBar) {
			consoleObservableLogger.debug(`>>> Entering _minimumPartWidthForActivation(view=${view})`);
		consoleObservableLogger.debug(`<<< Exiting _minimumPartWidthForActivation(view=${view})`);
			return view.minimumWidth + this._dockedAuxiliaryBarWidth;
		}
		return super._minimumPartWidthForActivation(view);
	}

	protected override _topRightSectionChildren(sessionsNode: ISerializedNode, editorNode: ISerializedNode, _auxiliaryBarNode: ISerializedNode, customViewGridNode: ISerializedNode): ISerializedNode[] {
		consoleObservableLogger.debug(`>>> Entering _topRightSectionChildren(sessionsNode=${sessionsNode},editorNode=${editorNode},_auxiliaryBarNode=${_auxiliaryBarNode},customViewGridNode=${customViewGridNode})`);
		// The auxiliary bar is inside the editor part and omitted from the grid.
		consoleObservableLogger.debug(`<<< Exiting _topRightSectionChildren(sessionsNode=${sessionsNode},editorNode=${editorNode},_auxiliaryBarNode=${_auxiliaryBarNode},customViewGridNode=${customViewGridNode})`);
		return [sessionsNode, editorNode, customViewGridNode];
	}

	protected override _layoutSidePane(): void {
		consoleObservableLogger.debug('>>> Entering _layoutSidePane()');
		this._layoutDockedAuxBar();
		consoleObservableLogger.debug('<<< Exiting _layoutSidePane()');
	}

	protected override _layoutGrid(): void {
		const sessionsSize = this.workbenchGrid.getViewSize(this.sessionsPartView);
		consoleObservableLogger.debug(`_layoutGrid(): sessionsSize → ${sessionsSize}`);
		const editorSize = this.workbenchGrid.getViewSize(this.editorPartView);
		consoleObservableLogger.debug(`_layoutGrid(): editorSize → ${editorSize}`);
		const preserveRatio = this.partVisibility.editor
			&& this.workbenchGrid.isViewVisible(this.sessionsPartView)
			&& this.workbenchGrid.isViewVisible(this.editorPartView)
			&& sessionsSize.width > 0
			&& editorSize.width > 0;

		super._layoutGrid();

		if (preserveRatio) {
			consoleObservableLogger.debug('>>> Entering _layoutGrid()');
			this._preserveSessionsEditorRatio(sessionsSize.width, editorSize.width);
			consoleObservableLogger.debug('<<< Exiting _layoutGrid()');
		}
	}

	private _preserveSessionsEditorRatio(previousSessionsWidth: number, previousEditorWidth: number): void {
		const sessionsSize = this.workbenchGrid.getViewSize(this.sessionsPartView);
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): sessionsSize → ${sessionsSize}`);
		const editorSize = this.workbenchGrid.getViewSize(this.editorPartView);
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): editorSize → ${editorSize}`);
		const previousTotalWidth = previousSessionsWidth + previousEditorWidth;
		const totalWidth = sessionsSize.width + editorSize.width;
		if (totalWidth === previousTotalWidth) {
			consoleObservableLogger.debug(`>>> Entering _preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth})`);
			consoleObservableLogger.debug(`<<< Exiting _preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth})`);
			return;
		}

		const minimumEditorWidth = this._minimumPartWidthForActivation(this.editorPartView);
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): minimumEditorWidth → ${minimumEditorWidth}`);
		const maximumEditorWidth = totalWidth - this._minimumPartWidthForActivation(this.sessionsPartView);
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): maximumEditorWidth → ${maximumEditorWidth}`);
		if (maximumEditorWidth < minimumEditorWidth) {
			return;
		}

		const proportionalEditorWidth = Math.round(totalWidth * previousEditorWidth / previousTotalWidth);
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): proportionalEditorWidth → ${proportionalEditorWidth}`);
		const targetEditorWidth = Math.min(maximumEditorWidth, Math.max(minimumEditorWidth, proportionalEditorWidth));
		consoleObservableLogger.debug(`_preserveSessionsEditorRatio(previousSessionsWidth=${previousSessionsWidth},previousEditorWidth=${previousEditorWidth}): targetEditorWidth → ${targetEditorWidth}`);
		if (targetEditorWidth === editorSize.width) {
			return;
		}

		this._runWithEditorResizeSyncSuspended(() => {
			this.workbenchGrid.resizeView(this.editorPartView, {
				width: targetEditorWidth,
				height: editorSize.height
			});
		});
	}

	protected override _applyEditorAreaVisibility(): void {
		consoleObservableLogger.debug('>>> Entering _applyEditorAreaVisibility()');
		// The auxiliary bar is docked inside the editor node rather than being a
		// grid view of its own, so the node covers both.
		this.workbenchGrid.setViewVisible(this.editorPartView, this._editorNodeShouldBeVisible());
		this._layoutDockedAuxBar();
		consoleObservableLogger.debug('<<< Exiting _applyEditorAreaVisibility()');
	}

	protected override _onGridDidChange(): void {
		consoleObservableLogger.debug('>>> Entering _onGridDidChange()');
		const nodeWidth = this.workbenchGrid.getViewSize(this.editorPartView).width;
		consoleObservableLogger.debug(`_onGridDidChange(): nodeWidth → ${nodeWidth}`);
		this._syncEditorVisibility(nodeWidth);
		consoleObservableLogger.debug('<<< Exiting _onGridDidChange()');
	}

	protected override _onEditorNodeResized(nodeWidth: number): void {
		consoleObservableLogger.debug(`>>> Entering _onEditorNodeResized(nodeWidth=${nodeWidth})`);
		this._syncEditorVisibility(nodeWidth);
		consoleObservableLogger.debug(`<<< Exiting _onEditorNodeResized(nodeWidth=${nodeWidth})`);
	}

	protected override _fireDidChangePartVisibility(partId: Parts, visible: boolean, source?: 'resize'): void {
		if (partId === Parts.AUXILIARYBAR_PART && source !== 'resize') {
			consoleObservableLogger.debug(`>>> Entering _fireDidChangePartVisibility(partId=${partId},visible=${visible},source=${source})`);
			this._editorWidthAfterDetailAutoHide = undefined;
		}
		super._fireDidChangePartVisibility(partId, visible, source);
	}

	private _syncEditorVisibility(nodeWidth: number): void {
		if (this._syncingEditorVisibility) {
			consoleObservableLogger.debug(`>>> Entering _syncEditorVisibility(nodeWidth=${nodeWidth})`);
			consoleObservableLogger.debug(`<<< Exiting _syncEditorVisibility(nodeWidth=${nodeWidth})`);
			return;
		}
		// A session-switch / reload layout restore holds `suppressEditorPartAutoVisibility`
		// while it applies the working set, which can widen the docked node before the
		// controller has set the target editor-part visibility. The width-based sync must
		// not race that: revealing (or hiding) the editor here from the restored geometry
		// flickers the editor open for a Detail-only session (and can persist it on reload).
		// Only the user dragging the sash (unsuppressed) should drive width-based visibility.
		if (this._isEditorPartAutoVisibilitySuppressed) {
			return;
		}

		this._syncingEditorVisibility = true;
		try {
			consoleObservableLogger.debug(`_syncEditorVisibility(nodeWidth=${nodeWidth}): this._syncingEditorVisibility → ${this._syncingEditorVisibility}`);
			const detailFitsBesideEditor = nodeWidth >= this._dockedAuxiliaryBarWidth + EDITOR_PART_MINIMUM_WIDTH;
			if (this.partVisibility.editor && this.partVisibility.auxiliaryBar && !detailFitsBesideEditor) {
				this._editorWidthAfterDetailAutoHide = nodeWidth;
				this.setAuxiliaryBarHiddenForResize(true);
				consoleObservableLogger.debug(`_syncEditorVisibility(nodeWidth=${nodeWidth}): this._editorWidthAfterDetailAutoHide → ${this._editorWidthAfterDetailAutoHide}`);
				return;
			}

			const detailShowThreshold = this._editorWidthAfterDetailAutoHide === undefined
				? undefined
				: this._editorWidthAfterDetailAutoHide + this._dockedAuxiliaryBarWidth;
			if (this.partVisibility.editor && !this.partVisibility.auxiliaryBar && detailShowThreshold !== undefined && nodeWidth >= detailShowThreshold) {
				this.setAuxiliaryBarHiddenForResize(false);
				this._editorWidthAfterDetailAutoHide = undefined;
				return;
			}

			const editorContentVisible = nodeWidth > this._dockedAuxiliaryBarWidth + SinglePaneWorkbench._EDITOR_CONTENT_VISIBLE_THRESHOLD;

			// Hide: editor content is visible and the node is squeezed down to the detail
			// width. Only hide when the detail is visible, so we don't hide when both parts
			// are closed.
			if (this.partVisibility.editor && !editorContentVisible && this.partVisibility.auxiliaryBar) {
				this.partVisibility.editor = false;
				this._setMainEditorAreaHidden(true);
				this._editorRevealedExplicitly = false;
				this._layoutDockedAuxBar();
				consoleObservableLogger.debug(`_syncEditorVisibility(nodeWidth=${nodeWidth}): this._editorRevealedExplicitly → ${this._editorRevealedExplicitly}`);
				this._fireDidChangePartVisibility(Parts.EDITOR_PART, false);
				this._savePartVisibility();
				return;
			}

		} finally {
			this._syncingEditorVisibility = false;
		}
	}

	protected override _runWithEditorResizeSyncSuspended(fn: () => void): void {
		this._syncingEditorVisibility = true;
		try {
			consoleObservableLogger.debug(`_runWithEditorResizeSyncSuspended(fn=${fn}): this._syncingEditorVisibility → ${this._syncingEditorVisibility}`);
			fn();
		} finally {
			this._syncingEditorVisibility = false;
		}
	}

	protected override _applyEditorVisibility(hidden: boolean): void {
		if (hidden) {
			consoleObservableLogger.debug(`>>> Entering _applyEditorVisibility(hidden=${hidden})`);
			this._restoreEqualSplitOnDetailsHide = false;
			this._editorWidthAfterDetailAutoHide = undefined;
			consoleObservableLogger.debug(`<<< Exiting _applyEditorVisibility(hidden=${hidden})`);
			consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): this._restoreEqualSplitOnDetailsHide → ${this._restoreEqualSplitOnDetailsHide}`);
		}

		consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): this._editorWidthAfterDetailAutoHide → ${this._editorWidthAfterDetailAutoHide}`);
		// Part sizes are workbench-global, so hiding the side pane must not discard the
		// user's chosen editor width. Capture the current editor content width before the
		// grid collapses the node, so revealing later — e.g. switching back from a session
		// that closed the pane — restores it instead of resetting to the default split.
		if (hidden) {
			const contentWidth = this._persistedEditorWidth(this.workbenchGrid.getViewSize(this.editorPartView).width);
			consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): contentWidth → ${contentWidth}`);
			if (contentWidth !== undefined && contentWidth >= EDITOR_PART_MINIMUM_WIDTH) {
				this._savedPartSizes = { ...this._savedPartSizes, editor: contentWidth };
			}
		}

		consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): this._savedPartSizes → ${this._savedPartSizes}`);
		// When revealing without a captured "Hide Editor" size to restore, prefer the
		// remembered global editor width and only fall back to the equal split
		// when there is no known good width (a genuine first open).
		const dockedEditorSizeBeforeHide = this._memento.dockedEditorSizeBeforeHide;
		const savedEditorWidth = this._savedPartSizes.editor;
		const canRestoreSavedWidth = savedEditorWidth !== undefined && savedEditorWidth >= EDITOR_PART_MINIMUM_WIDTH;
		const shouldRestoreDockedEditorSize = !hidden && this.partVisibility.auxiliaryBar && !!dockedEditorSizeBeforeHide;
		const shouldRestoreSavedWidth = !hidden && !shouldRestoreDockedEditorSize && canRestoreSavedWidth;
		const shouldApplyEvenSplit = !hidden && !shouldRestoreDockedEditorSize && !shouldRestoreSavedWidth;

		this.workbenchGrid.setViewVisible(
			this.editorPartView,
			this._editorNodeShouldBeVisible(),
			shouldApplyEvenSplit ? Sizing.Distribute : undefined
		);

		if (hidden) {
			// Preserve the combined width before shrinking the shared node to Details-only.
			if (this.partVisibility.auxiliaryBar) {
				this._memento.dockedEditorSizeBeforeHide = this.workbenchGrid.getViewSize(this.editorPartView);
				this.workbenchGrid.resizeView(this.editorPartView, {
					width: this._dockedAuxiliaryBarWidth,
					height: this._memento.dockedEditorSizeBeforeHide.height
				});
			} else {
				this._memento.dockedEditorSizeBeforeHide = undefined;
			}
		} else if (shouldRestoreDockedEditorSize && dockedEditorSizeBeforeHide) {
			this.workbenchGrid.resizeView(this.editorPartView, dockedEditorSizeBeforeHide);
			this._memento.dockedEditorSizeBeforeHide = undefined;
		} else if (shouldRestoreSavedWidth) {
			this._memento.dockedEditorSizeBeforeHide = undefined;
			const height = this.workbenchGrid.getViewSize(this.editorPartView).height;
			consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): height → ${height}`);
			const detailWidth = this.partVisibility.auxiliaryBar ? this._dockedAuxiliaryBarWidth : 0;
			this.workbenchGrid.resizeView(this.editorPartView, { width: savedEditorWidth + detailWidth, height });
		} else if (!hidden) {
			this._memento.dockedEditorSizeBeforeHide = undefined;
		}

		if (shouldApplyEvenSplit) {
			this._hasAppliedInitialEditorSplit = true;
		}
		this._layoutDockedAuxBar();
		consoleObservableLogger.debug(`_applyEditorVisibility(hidden=${hidden}): this._hasAppliedInitialEditorSplit → ${this._hasAppliedInitialEditorSplit}`);
		this._fireDidChangePartVisibility(Parts.EDITOR_PART, !hidden);
		this._notifyContainerDidLayout();
	}

	protected override _onWillHideAuxiliaryBar(hidden: boolean): void {
		if (hidden && !this.partVisibility.editor && !this._isEditorPartAutoVisibilitySuppressed) {
			consoleObservableLogger.debug(`>>> Entering _onWillHideAuxiliaryBar(hidden=${hidden})`);
			this.setEditorHidden(false, /* explicit */ true);
			consoleObservableLogger.debug(`<<< Exiting _onWillHideAuxiliaryBar(hidden=${hidden})`);
		}
	}

	/**
	 * No-op unless detail-only (editor content hidden): there the shared node is a
	 * snap view, so sash-drag collapse/reveal maps onto hiding/showing the auxiliary bar.
	 */
	protected override _onEditorPartGridVisibilityChange(visible: boolean): void {
		if (this.partVisibility.editor) {
			consoleObservableLogger.debug(`>>> Entering _onEditorPartGridVisibilityChange(visible=${visible})`);
			consoleObservableLogger.debug(`<<< Exiting _onEditorPartGridVisibilityChange(visible=${visible})`);
			return;
		}
		if (!visible) {
			const suppression = this.suppressEditorPartAutoVisibility();
			consoleObservableLogger.debug(`_onEditorPartGridVisibilityChange(visible=${visible}): suppression → ${suppression}`);
			try {
				this.setAuxiliaryBarHiddenForResize(true);
			} finally {
				suppression.dispose();
			}
			return;
		}
		this.setAuxiliaryBarHiddenForResize(false);
	}

	protected override _applyAuxiliaryBarVisibility(hidden: boolean, source?: 'resize'): void {
		// The auxiliary bar is docked inside the editor part (not a grid view), so
		// drive its visibility through the docked layout and fire the visibility
		// event the grid path would otherwise raise (the layout controller listens
		// for it to capture per-session state).
		if (this.workbenchGrid) {
			consoleObservableLogger.debug(`>>> Entering _applyAuxiliaryBarVisibility(hidden=${hidden},source=${source})`);
			this.workbenchGrid.setViewVisible(
				this.editorPartView,
				this._editorNodeShouldBeVisible()
			);
			if (hidden && !source && this._effectiveVisible(Parts.EDITOR_PART)) {
				const editorNodeSize = this.workbenchGrid.getViewSize(this.editorPartView);
				const targetWidth = this._restoreEqualSplitOnDetailsHide
					? Math.round((this.workbenchGrid.getViewSize(this.sessionsPartView).width + editorNodeSize.width) / 2)
					: editorNodeSize.width - DockedAuxiliaryBarController.getEffectiveWidth(this._dockedAuxiliaryBarWidth, editorNodeSize.width);
				this._restoreEqualSplitOnDetailsHide = false;
				this._runWithEditorResizeSyncSuspended(() => {
					consoleObservableLogger.debug(`_applyAuxiliaryBarVisibility(hidden=${hidden},source=${source}): this._restoreEqualSplitOnDetailsHide → ${this._restoreEqualSplitOnDetailsHide}`);
					this.workbenchGrid.resizeView(this.editorPartView, {
						width: Math.max(this.editorPartView.minimumWidth, targetWidth),
						height: editorNodeSize.height
					});
				});
			} else if (!hidden && !source && this._effectiveVisible(Parts.EDITOR_PART)) {
				const editorNodeSize = this.workbenchGrid.getViewSize(this.editorPartView);
				consoleObservableLogger.debug(`_applyAuxiliaryBarVisibility(hidden=${hidden},source=${source}): editorNodeSize → ${editorNodeSize}`);
				const savedEditorWidth = this._savedPartSizes.editor;
				const canRestoreSavedWidth = this._isEditorPartAutoVisibilitySuppressed
					&& savedEditorWidth !== undefined
					&& savedEditorWidth >= EDITOR_PART_MINIMUM_WIDTH;
				const targetWidth = canRestoreSavedWidth
					? savedEditorWidth + this._dockedAuxiliaryBarWidth
					: editorNodeSize.width + this._dockedAuxiliaryBarWidth;
				this._runWithEditorResizeSyncSuspended(() => {
					this.workbenchGrid.resizeView(this.editorPartView, {
						width: targetWidth,
						height: editorNodeSize.height
					});
				});
			}
			if (!hidden && !this.partVisibility.editor) {
				this._syncingEditorVisibility = true;
				try {
					consoleObservableLogger.debug(`_applyAuxiliaryBarVisibility(hidden=${hidden},source=${source}): this._syncingEditorVisibility → ${this._syncingEditorVisibility}`);
					this.workbenchGrid.resizeView(this.editorPartView, {
						width: this._dockedAuxiliaryBarWidth,
						height: this.workbenchGrid.getViewSize(this.editorPartView).height
					});
				} finally {
					this._syncingEditorVisibility = false;
				}
			consoleObservableLogger.debug(`<<< Exiting _applyAuxiliaryBarVisibility(hidden=${hidden},source=${source})`);
			}
		}
		this._layoutDockedAuxBar();
		this._fireDidChangePartVisibility(Parts.AUXILIARYBAR_PART, !hidden, source);
		this._notifyContainerDidLayout();
	}

	protected override _shouldOpenAuxiliaryPaneComposite(containerId: string): boolean {
		consoleObservableLogger.debug(`>>> Entering _shouldOpenAuxiliaryPaneComposite(containerId=${containerId})`);
		// Never force-open a container that has no active views: doing so would leave
		// the detail panel rendered but blank while the toggle/context key reads "on".
		consoleObservableLogger.debug(`<<< Exiting _shouldOpenAuxiliaryPaneComposite(containerId=${containerId})`);
		return this._isAuxViewContainerActive(containerId);
	}

	protected override _handleAllEditorsClosed(): void {
		consoleObservableLogger.debug('>>> Entering _handleAllEditorsClosed()');
		// Lifecycle strategies own empty-group behavior in the single-pane layout.
		consoleObservableLogger.debug('<<< Exiting _handleAllEditorsClosed()');
	}

}
