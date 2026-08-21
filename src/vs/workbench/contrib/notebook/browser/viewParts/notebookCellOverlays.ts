consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createFastDomNode, FastDomNode } from '../../../../../base/browser/fastDomNode.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { INotebookCellOverlay, INotebookCellOverlayChangeAccessor, INotebookViewCellsUpdateEvent } from '../notebookBrowser.js';
import { NotebookCellListView } from '../view/notebookCellListView.js';
import { CellViewModel } from '../viewModel/notebookViewModelImpl.js';

interface INotebookCellOverlayWidget {
	overlayId: string;
	overlay: INotebookCellOverlay;
	domNode: FastDomNode<HTMLElement>;
}

export class NotebookCellOverlays extends Disposable {
	private _lastOverlayId = 0;
	public domNode: FastDomNode<HTMLElement>;
	private _overlays: { [key: string]: INotebookCellOverlayWidget } = Object.create(null);

	constructor(
		private readonly listView: NotebookCellListView<CellViewModel>
	) {
		super();
		this.domNode = createFastDomNode(document.createElement('div'));
		this.domNode.setClassName('cell-overlays');
		this.domNode.setPosition('absolute');
		this.domNode.setAttribute('role', 'presentation');
		this.domNode.setAttribute('aria-hidden', 'true');
		this.domNode.setWidth('100%');

		this.listView.containerDomNode.appendChild(this.domNode.domNode);
	}

	changeCellOverlays(callback: (changeAccessor: INotebookCellOverlayChangeAccessor) => void): boolean {
		let overlaysHaveChanged = false;
		consoleObservableLogger.debug(`changeCellOverlays(callback=${callback}): overlaysHaveChanged → ${overlaysHaveChanged}`);
		const changeAccessor: INotebookCellOverlayChangeAccessor = {
			addOverlay: (overlay: INotebookCellOverlay): string => {
				overlaysHaveChanged = true;
				return this._addOverlay(overlay);
			},
			removeOverlay: (id: string): void => {
				overlaysHaveChanged = true;
				this._removeOverlay(id);
			},
			layoutOverlay: (id: string): void => {
				overlaysHaveChanged = true;
				this._layoutOverlay(id);
			}
		};

		callback(changeAccessor);

		return overlaysHaveChanged;
	}

	onCellsChanged(e: INotebookViewCellsUpdateEvent): void {
		consoleObservableLogger.debug(`>>> Entering onCellsChanged(e=${e})`);
		this.layout();
		consoleObservableLogger.debug(`<<< Exiting onCellsChanged(e=${e})`);
	}

	onHiddenRangesChange() {
		consoleObservableLogger.debug('>>> Entering onHiddenRangesChange()');
		this.layout();
		consoleObservableLogger.debug('<<< Exiting onHiddenRangesChange()');
	}

	layout() {
		consoleObservableLogger.debug('>>> Entering layout()');
		for (const id in this._overlays) {
			this._layoutOverlay(id);
			consoleObservableLogger.debug('<<< Exiting layout()');
		}
	}

	private _addOverlay(overlay: INotebookCellOverlay): string {
		consoleObservableLogger.debug(`>>> Entering _addOverlay(overlay=${overlay})`);
		const overlayId = `${++this._lastOverlayId}`;

		const overlayWidget = {
			overlayId,
			overlay,
			domNode: createFastDomNode(overlay.domNode)
		};

		this._overlays[overlayId] = overlayWidget;
		overlayWidget.domNode.setClassName('cell-overlay');
		overlayWidget.domNode.setPosition('absolute');
		this.domNode.appendChild(overlayWidget.domNode);

		consoleObservableLogger.debug(`<<< Exiting _addOverlay(overlay=${overlay})`);
		return overlayId;
	}

	private _removeOverlay(id: string): void {
		const overlay = this._overlays[id];
		if (overlay) {
			consoleObservableLogger.debug(`>>> Entering _removeOverlay(id=${id})`);
			// overlay.overlay.dispose();
			try {
				this.domNode.removeChild(overlay.domNode);
			} catch {
				consoleObservableLogger.error(`Exception in _removeOverlay(id=${id}): (no error binding)`);
				// no op
			}

			delete this._overlays[id];
			consoleObservableLogger.debug(`<<< Exiting _removeOverlay(id=${id})`);
		}
	}

	private _layoutOverlay(id: string): void {
		const overlay = this._overlays[id];
		if (!overlay) {
			consoleObservableLogger.debug(`>>> Entering _layoutOverlay(id=${id})`);
			return;
		}

		const isInHiddenRanges = this._isInHiddenRanges(overlay);
		consoleObservableLogger.debug(`_layoutOverlay(id=${id}): isInHiddenRanges → ${isInHiddenRanges}`);
		if (isInHiddenRanges) {
			overlay.domNode.setDisplay('none');
			return;
		}

		overlay.domNode.setDisplay('block');
		const index = this.listView.indexOf(overlay.overlay.cell as CellViewModel);
		if (index === -1) {
			// should not happen
			return;
		}

		const top = this.listView.elementTop(index);
		overlay.domNode.setTop(top);
		consoleObservableLogger.debug(`_layoutOverlay(id=${id}): top → ${top}`);
	}

	private _isInHiddenRanges(zone: INotebookCellOverlayWidget) {
		consoleObservableLogger.debug(`>>> Entering _isInHiddenRanges(zone=${zone})`);
		const index = this.listView.indexOf(zone.overlay.cell as CellViewModel);
		if (index === -1) {
		consoleObservableLogger.debug(`<<< Exiting _isInHiddenRanges(zone=${zone})`);
			return true;
		}

		return false;
	}
}


