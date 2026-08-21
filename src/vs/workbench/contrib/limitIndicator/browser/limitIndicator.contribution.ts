/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';
import Severity from '../../../../base/common/severity.js';
import { ICodeEditor, getCodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ILanguageStatus, ILanguageStatusService } from '../../../services/languageStatus/common/languageStatusService.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions as WorkbenchExtensions, IWorkbenchContributionsRegistry, IWorkbenchContribution } from '../../../common/contributions.js';
import { LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { Event } from '../../../../base/common/event.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();

import { FoldingController } from '../../../../editor/contrib/folding/browser/folding.js';
import { ColorDetector } from '../../../../editor/contrib/colorPicker/browser/colorDetector.js';

const openSettingsCommand = 'workbench.action.openSettings';
const configureSettingsLabel = nls.localize('status.button.configure', "Configure");

/**
 * Uses that language status indicator to show information which language features have been limited for performance reasons.
 * Currently this is used for folding ranges and for color decorators.
 */
export class LimitIndicatorContribution extends Disposable implements IWorkbenchContribution {

	constructor(
		@IEditorService editorService: IEditorService,
		@ILanguageStatusService languageStatusService: ILanguageStatusService
	) {
		super();

		const accessors = [new ColorDecorationAccessor(), new FoldingRangeAccessor()];
		consoleObservableLogger.debug(`constructor(editorService=${editorService},languageStatusService=${languageStatusService}): accessors → ${accessors}`);
		const statusEntries = accessors.map(indicator => new LanguageStatusEntry(languageStatusService, indicator));
		consoleObservableLogger.debug(`constructor(editorService=${editorService},languageStatusService=${languageStatusService}): statusEntries → ${statusEntries}`);
		statusEntries.forEach(entry => this._register(entry));

		let control: unknown;

		const onActiveEditorChanged = () => {
			consoleObservableLogger.debug('>>> Entering onActiveEditorChanged()');
			const activeControl = editorService.activeTextEditorControl;
			if (activeControl === control) {
				consoleObservableLogger.debug(`onActiveEditorChanged(): activeControl → ${activeControl}`);
				return;
			}
			control = activeControl;
			const editor = getCodeEditor(activeControl);
			consoleObservableLogger.debug(`onActiveEditorChanged(): editor → ${editor}`);

			statusEntries.forEach(statusEntry => statusEntry.onActiveEditorChanged(editor));
			consoleObservableLogger.debug(`>>> Entering onActiveEditorChanged(editor=${editor})`);
			consoleObservableLogger.debug(`onActiveEditorChanged(editor=${editor}): this._indicatorChangeListener → ${this._indicatorChangeListener}`);
			consoleObservableLogger.debug('<<< Exiting onActiveEditorChanged()');
		};
		this._register(editorService.onDidActiveEditorChange(onActiveEditorChanged));

		onActiveEditorChanged();
	}

}


export interface LimitInfo {
	readonly onDidChange: Event<void>;

	readonly computed: number;
	readonly limited: number | false;
}

interface LanguageFeatureAccessor {
	readonly id: string;
	readonly name: string;
	readonly label: string;
	readonly source: string;
	readonly settingsId: string;
	getLimitReporter(editor: ICodeEditor): LimitInfo | undefined;
}

class ColorDecorationAccessor implements LanguageFeatureAccessor {
	readonly id = 'decoratorsLimitInfo';
	readonly name = nls.localize('colorDecoratorsStatusItem.name', 'Color Decorator Status');
	readonly label = nls.localize('status.limitedColorDecorators.short', 'Color decorators');
	readonly source = nls.localize('colorDecoratorsStatusItem.source', 'Color Decorators');
	readonly settingsId = 'editor.colorDecoratorsLimit';

	getLimitReporter(editor: ICodeEditor): LimitInfo | undefined {
		consoleObservableLogger.debug(`>>> Entering getLimitReporter(editor=${editor})`);
		consoleObservableLogger.debug(`<<< Exiting getLimitReporter(editor=${editor})`);
		return ColorDetector.get(editor)?.limitReporter;
	}
}

class FoldingRangeAccessor implements LanguageFeatureAccessor {
	readonly id = 'foldingLimitInfo';
	readonly name = nls.localize('foldingRangesStatusItem.name', 'Folding Status');
	readonly label = nls.localize('status.limitedFoldingRanges.short', 'Folding ranges');
	readonly source = nls.localize('foldingRangesStatusItem.source', 'Folding');
	readonly settingsId = 'editor.foldingMaximumRegions';

	getLimitReporter(editor: ICodeEditor): LimitInfo | undefined {
		return FoldingController.get(editor)?.limitReporter;
	}
}

class LanguageStatusEntry implements IDisposable {

	private _limitStatusItem: IDisposable | undefined;
	private _indicatorChangeListener: IDisposable | undefined;

	constructor(private languageStatusService: ILanguageStatusService, private accessor: LanguageFeatureAccessor) {
	}

	onActiveEditorChanged(editor: ICodeEditor | null): boolean {
		if (this._indicatorChangeListener) {
			this._indicatorChangeListener.dispose();
			this._indicatorChangeListener = undefined;
		}

		let info: LimitInfo | undefined;
		if (editor) {
			info = this.accessor.getLimitReporter(editor);
		}
		this.updateStatusItem(info);
		if (info) {
			this._indicatorChangeListener = info.onDidChange(_ => {
				this.updateStatusItem(info);
			});
			return true;
		}
		return false;
	}


	private updateStatusItem(info: LimitInfo | undefined) {
		consoleObservableLogger.debug(`>>> Entering updateStatusItem(info=${info})`);
		if (this._limitStatusItem) {
			this._limitStatusItem.dispose();
			this._limitStatusItem = undefined;
		}
		if (info && info.limited !== false) {
			consoleObservableLogger.debug(`updateStatusItem(info=${info}): this._limitStatusItem → ${this._limitStatusItem}`);
			const status: ILanguageStatus = {
				id: this.accessor.id,
				selector: '*',
				name: this.accessor.name,
				severity: Severity.Warning,
				label: this.accessor.label,
				detail: nls.localize('status.limited.details', 'only {0} shown for performance reasons', info.limited),
				command: { id: openSettingsCommand, arguments: [this.accessor.settingsId], title: configureSettingsLabel },
				accessibilityInfo: undefined,
				source: this.accessor.source,
				busy: false
			};
			this._limitStatusItem = this.languageStatusService.addStatus(status);
			consoleObservableLogger.debug(`<<< Exiting updateStatusItem(info=${info})`);
		}
	}

	public dispose() {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._limitStatusItem?.dispose();
		this._limitStatusItem = undefined;
		this._indicatorChangeListener?.dispose();
		consoleObservableLogger.debug(`dispose(): this._limitStatusItem → ${this._limitStatusItem}`);
		consoleObservableLogger.debug(`dispose(): this._indicatorChangeListener → ${this._indicatorChangeListener}`);
		this._indicatorChangeListener = undefined;
	}
}

Registry.as<IWorkbenchContributionsRegistry>(WorkbenchExtensions.Workbench).registerWorkbenchContribution(
	LimitIndicatorContribution,
	LifecyclePhase.Restored
);
