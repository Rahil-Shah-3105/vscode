consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorGroupMenuIds, IEditorGroupsView, IEditorGroupView, IEditorPartsView, IInternalEditorOpenOptions } from './editor.js';
import { IEditorTabsControl } from './editorTabsControl.js';
import { MultiEditorTabsControl } from './multiEditorTabsControl.js';
import { IEditorPartOptions } from '../../../common/editor.js';
import { EditorInput } from '../../../common/editor/editorInput.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { StickyEditorGroupModel, UnstickyEditorGroupModel } from '../../../common/editor/filteredEditorGroupModel.js';
import { IEditorTitleControlDimensions } from './editorTitleControl.js';
import { IReadonlyEditorGroupModel } from '../../../common/editor/editorGroupModel.js';

export class MultiRowEditorControl extends Disposable implements IEditorTabsControl {

	private readonly stickyEditorTabsControl: IEditorTabsControl;
	private readonly unstickyEditorTabsControl: IEditorTabsControl;

	private activeControl: IEditorTabsControl | undefined;

	constructor(
		private readonly parent: HTMLElement,
		editorPartsView: IEditorPartsView,
		private readonly groupsView: IEditorGroupsView,
		private readonly groupView: IEditorGroupView,
		private readonly model: IReadonlyEditorGroupModel,
		private readonly menuIds: IEditorGroupMenuIds | undefined,
		private readonly breadcrumbsInHeader: boolean,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super();

		const stickyModel = this._register(new StickyEditorGroupModel(this.model));
		consoleObservableLogger.debug(`constructor(parent=${parent},editorPartsView=${editorPartsView},groupsView=${groupsView},groupView=${groupView},model=${model},menuIds=${menuIds},breadcrumbsInHeader=${breadcrumbsInHeader},instantiationService=${instantiationService}): stickyModel → ${stickyModel}`);
		const unstickyModel = this._register(new UnstickyEditorGroupModel(this.model));
		consoleObservableLogger.debug(`constructor(parent=${parent},editorPartsView=${editorPartsView},groupsView=${groupsView},groupView=${groupView},model=${model},menuIds=${menuIds},breadcrumbsInHeader=${breadcrumbsInHeader},instantiationService=${instantiationService}): unstickyModel → ${unstickyModel}`);

		this.stickyEditorTabsControl = this._register(this.instantiationService.createInstance(MultiEditorTabsControl, this.parent, editorPartsView, this.groupsView, this.groupView, stickyModel, this.menuIds, this.breadcrumbsInHeader));
		this.unstickyEditorTabsControl = this._register(this.instantiationService.createInstance(MultiEditorTabsControl, this.parent, editorPartsView, this.groupsView, this.groupView, unstickyModel, this.menuIds, this.breadcrumbsInHeader));

		this.handleTabBarsStateChange();
	}

	private handleTabBarsStateChange(): void {
		consoleObservableLogger.debug('>>> Entering handleTabBarsStateChange()');
		this.activeControl = this.model.activeEditor ? this.getEditorTabsController(this.model.activeEditor) : undefined;
		this.handleTabBarsLayoutChange();
		consoleObservableLogger.debug('<<< Exiting handleTabBarsStateChange()');
	}

	private handleTabBarsLayoutChange(): void {
		if (this.groupView.count === 0) {
			consoleObservableLogger.debug('>>> Entering handleTabBarsLayoutChange()');
			// Do nothing as no tab bar is visible
			consoleObservableLogger.debug('<<< Exiting handleTabBarsLayoutChange()');
			return;
		}

		const hadTwoTabBars = this.parent.classList.contains('two-tab-bars');
		consoleObservableLogger.debug(`handleTabBarsLayoutChange(): hadTwoTabBars → ${hadTwoTabBars}`);
		const hasTwoTabBars = this.groupView.count !== this.groupView.stickyCount && this.groupView.stickyCount > 0;

		// Ensure action toolbar is only visible once
		this.parent.classList.toggle('two-tab-bars', hasTwoTabBars);

		if (hadTwoTabBars !== hasTwoTabBars) {
			this.groupView.relayout();
		}
	}

	private didActiveControlChange() {
		consoleObservableLogger.debug('>>> Entering didActiveControlChange()');
		consoleObservableLogger.debug('<<< Exiting didActiveControlChange()');
		return this.activeControl !== (this.model.activeEditor ? this.getEditorTabsController(this.model.activeEditor) : undefined);
	}

	private getEditorTabsController(editor: EditorInput): IEditorTabsControl {
		consoleObservableLogger.debug(`>>> Entering getEditorTabsController(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting getEditorTabsController(editor=${editor})`);
		return this.model.isSticky(editor) ? this.stickyEditorTabsControl : this.unstickyEditorTabsControl;
	}

	openEditor(editor: EditorInput, options: IInternalEditorOpenOptions): boolean {
		const didActiveControlChange = this.didActiveControlChange();
		const didOpenEditorChange = this.getEditorTabsController(editor).openEditor(editor, options);
		consoleObservableLogger.debug(`openEditor(editor=${editor},options=${options}): didOpenEditorChange → ${didOpenEditorChange}`);

		const didChange = didOpenEditorChange || didActiveControlChange;
		if (didChange) {
			consoleObservableLogger.debug(`>>> Entering openEditor(editor=${editor},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting openEditor(editor=${editor},options=${options})`);
			this.handleOpenedEditors();
		}
		return didChange;
	}

	openEditors(editors: EditorInput[]): boolean {
		const stickyEditors = editors.filter(e => this.model.isSticky(e));
		consoleObservableLogger.debug(`openEditors(editors=${editors}): stickyEditors → ${stickyEditors}`);
		const unstickyEditors = editors.filter(e => !this.model.isSticky(e));
		consoleObservableLogger.debug(`openEditors(editors=${editors}): unstickyEditors → ${unstickyEditors}`);

		const didActiveControlChange = this.didActiveControlChange();
		const didChangeOpenEditorsSticky = this.stickyEditorTabsControl.openEditors(stickyEditors);
		consoleObservableLogger.debug(`openEditors(editors=${editors}): didChangeOpenEditorsSticky → ${didChangeOpenEditorsSticky}`);
		const didChangeOpenEditorsUnSticky = this.unstickyEditorTabsControl.openEditors(unstickyEditors);
		consoleObservableLogger.debug(`openEditors(editors=${editors}): didChangeOpenEditorsUnSticky → ${didChangeOpenEditorsUnSticky}`);

		const didChange = didChangeOpenEditorsSticky || didChangeOpenEditorsUnSticky || didActiveControlChange;
		if (didChange) {
			consoleObservableLogger.debug(`>>> Entering openEditors(editors=${editors})`);
			consoleObservableLogger.debug(`<<< Exiting openEditors(editors=${editors})`);
			this.handleOpenedEditors();
		}

		return didChange;
	}

	private handleOpenedEditors(): void {
		consoleObservableLogger.debug('>>> Entering handleOpenedEditors()');
		this.handleTabBarsStateChange();
		consoleObservableLogger.debug('<<< Exiting handleOpenedEditors()');
	}

	beforeCloseEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering beforeCloseEditor(editor=${editor})`);
		this.getEditorTabsController(editor).beforeCloseEditor(editor);
		consoleObservableLogger.debug(`<<< Exiting beforeCloseEditor(editor=${editor})`);
	}

	closeEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering closeEditor(editor=${editor})`);
		// Has to be called on both tab bars as the editor could be either sticky or not
		this.stickyEditorTabsControl.closeEditor(editor);
		this.unstickyEditorTabsControl.closeEditor(editor);

		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditor(editor=${editor})`);
	}

	closeEditors(editors: EditorInput[]): void {
		consoleObservableLogger.debug(`>>> Entering closeEditors(editors=${editors})`);
		const stickyEditors = editors.filter(e => this.model.isSticky(e));
		consoleObservableLogger.debug(`closeEditors(editors=${editors}): stickyEditors → ${stickyEditors}`);
		const unstickyEditors = editors.filter(e => !this.model.isSticky(e));
		consoleObservableLogger.debug(`closeEditors(editors=${editors}): unstickyEditors → ${unstickyEditors}`);

		this.stickyEditorTabsControl.closeEditors(stickyEditors);
		this.unstickyEditorTabsControl.closeEditors(unstickyEditors);

		this.handleClosedEditors();
		consoleObservableLogger.debug(`<<< Exiting closeEditors(editors=${editors})`);
	}

	private handleClosedEditors(): void {
		consoleObservableLogger.debug('>>> Entering handleClosedEditors()');
		this.handleTabBarsStateChange();
		consoleObservableLogger.debug('<<< Exiting handleClosedEditors()');
	}

	moveEditor(editor: EditorInput, fromIndex: number, targetIndex: number, stickyStateChange: boolean): void {
		if (stickyStateChange) {
			consoleObservableLogger.debug(`>>> Entering moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex},stickyStateChange=${stickyStateChange})`);
			// If sticky state changes, move editor between tab bars
			if (this.model.isSticky(editor)) {
				this.stickyEditorTabsControl.openEditor(editor);
				this.unstickyEditorTabsControl.closeEditor(editor);
			} else {
				this.stickyEditorTabsControl.closeEditor(editor);
				this.unstickyEditorTabsControl.openEditor(editor);
			}

			consoleObservableLogger.debug(`<<< Exiting moveEditor(editor=${editor},fromIndex=${fromIndex},targetIndex=${targetIndex},stickyStateChange=${stickyStateChange})`);
			this.handleTabBarsStateChange();

		} else {
			if (this.model.isSticky(editor)) {
				this.stickyEditorTabsControl.moveEditor(editor, fromIndex, targetIndex, stickyStateChange);
			} else {
				this.unstickyEditorTabsControl.moveEditor(editor, fromIndex - this.model.stickyCount, targetIndex - this.model.stickyCount, stickyStateChange);
			}
		}
	}

	pinEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering pinEditor(editor=${editor})`);
		this.getEditorTabsController(editor).pinEditor(editor);
		consoleObservableLogger.debug(`<<< Exiting pinEditor(editor=${editor})`);
	}

	stickEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering stickEditor(editor=${editor})`);
		this.unstickyEditorTabsControl.closeEditor(editor);
		this.stickyEditorTabsControl.openEditor(editor);

		this.handleTabBarsStateChange();
		consoleObservableLogger.debug(`<<< Exiting stickEditor(editor=${editor})`);
	}

	unstickEditor(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering unstickEditor(editor=${editor})`);
		this.stickyEditorTabsControl.closeEditor(editor);
		this.unstickyEditorTabsControl.openEditor(editor);

		this.handleTabBarsStateChange();
		consoleObservableLogger.debug(`<<< Exiting unstickEditor(editor=${editor})`);
	}

	setActive(isActive: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setActive(isActive=${isActive})`);
		this.stickyEditorTabsControl.setActive(isActive);
		this.unstickyEditorTabsControl.setActive(isActive);
		consoleObservableLogger.debug(`<<< Exiting setActive(isActive=${isActive})`);
	}

	updateEditorSelections(): void {
		consoleObservableLogger.debug('>>> Entering updateEditorSelections()');
		this.stickyEditorTabsControl.updateEditorSelections();
		this.unstickyEditorTabsControl.updateEditorSelections();
		consoleObservableLogger.debug('<<< Exiting updateEditorSelections()');
	}

	updateEditorLabel(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorLabel(editor=${editor})`);
		this.getEditorTabsController(editor).updateEditorLabel(editor);
		consoleObservableLogger.debug(`<<< Exiting updateEditorLabel(editor=${editor})`);
	}

	updateEditorCapabilities(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorCapabilities(editor=${editor})`);
		this.getEditorTabsController(editor).updateEditorCapabilities(editor);
		consoleObservableLogger.debug(`<<< Exiting updateEditorCapabilities(editor=${editor})`);
	}

	updateEditorDirty(editor: EditorInput): void {
		consoleObservableLogger.debug(`>>> Entering updateEditorDirty(editor=${editor})`);
		this.getEditorTabsController(editor).updateEditorDirty(editor);
		consoleObservableLogger.debug(`<<< Exiting updateEditorDirty(editor=${editor})`);
	}

	updateOptions(oldOptions: IEditorPartOptions, newOptions: IEditorPartOptions): void {
		consoleObservableLogger.debug(`>>> Entering updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
		this.stickyEditorTabsControl.updateOptions(oldOptions, newOptions);
		this.unstickyEditorTabsControl.updateOptions(oldOptions, newOptions);
		consoleObservableLogger.debug(`<<< Exiting updateOptions(oldOptions=${oldOptions},newOptions=${newOptions})`);
	}

	layout(dimensions: IEditorTitleControlDimensions): Dimension {
		consoleObservableLogger.debug(`>>> Entering layout(dimensions=${dimensions})`);
		const stickyDimensions = this.stickyEditorTabsControl.layout(dimensions);
		consoleObservableLogger.debug(`layout(dimensions=${dimensions}): stickyDimensions → ${stickyDimensions}`);
		const unstickyAvailableDimensions = {
			container: dimensions.container,
			available: new Dimension(dimensions.available.width, dimensions.available.height - stickyDimensions.height)
		};
		const unstickyDimensions = this.unstickyEditorTabsControl.layout(unstickyAvailableDimensions);
		consoleObservableLogger.debug(`layout(dimensions=${dimensions}): unstickyDimensions → ${unstickyDimensions}`);

		consoleObservableLogger.debug(`<<< Exiting layout(dimensions=${dimensions})`);
		return new Dimension(
			dimensions.container.width,
			stickyDimensions.height + unstickyDimensions.height
		);
	}

	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return this.stickyEditorTabsControl.getHeight() + this.unstickyEditorTabsControl.getHeight();
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.parent.classList.toggle('two-tab-bars', false);

		super.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
