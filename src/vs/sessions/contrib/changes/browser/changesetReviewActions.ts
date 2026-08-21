consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../../workbench/services/editor/common/editorService.js';
import { IChangesViewService } from '../common/changesViewService.js';
import { getChangesEditorFileStats } from './changesEditorLabels.js';
import { SessionChangesFileResourceContext } from './changesMultiDiffSourceResolver.js';
import { ChangesetReviewedFilesContext, ChangesetReviewSupportContext } from './changesViewService.js';
import { CHANGESET_REVIEW_ACTION_ID, SessionChangesEditor } from './sessionChangesEditor.js';

export class ChangesetReviewAction extends Action2 {
	constructor() {
		super({
			id: CHANGESET_REVIEW_ACTION_ID,
			title: localize('changeset.viewed', "Viewed"),
			f1: false,
			toggled: {
				condition: ContextKeyExpr.in(
					SessionChangesFileResourceContext.key,
					ChangesetReviewedFilesContext.key)
			},
			menu: {
				id: MenuId.MultiDiffEditorFileToolbar,
				when: ContextKeyExpr.and(
					ChangesetReviewSupportContext.isEqualTo(true),
					ContextKeyExpr.equals('resourceScheme', 'changes-multi-diff-source')
				),
				group: 'navigation',
				order: 100
			}
		});
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		const resource = args[0];
		if (!(resource instanceof URI)) {
			consoleObservableLogger.debug(`>>> Entering run(accessor=${accessor},args=${args})`);
			consoleObservableLogger.debug(`<<< Exiting run(accessor=${accessor},args=${args})`);
			return;
		}

		const changesViewService = accessor.get(IChangesViewService);
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): changesViewService → ${changesViewService}`);
		if (changesViewService.activeSessionChangesetObs.get()?.capabilities?.review !== true) {
			return;
		}

		// Guard against a resource forwarded by a stale editor row (e.g. mid session switch).
		const activeSessionChanges = changesViewService.activeSessionChangesObs.get();
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): activeSessionChanges → ${activeSessionChanges}`);
		if (!getChangesEditorFileStats(resource, activeSessionChanges)) {
			return;
		}

		const activeEditorPane = accessor.get(IEditorService).activeEditorPane;
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): activeEditorPane → ${activeEditorPane}`);

		const reviewedFiles = activeSessionChanges
			.filter(change => change.reviewed)
			.map(change => change.modifiedUri?.toString() ?? change.originalUri?.toString())
			.filter((uri: string | undefined) => uri !== undefined);

		const review = !reviewedFiles.includes(resource.toString());
		consoleObservableLogger.debug(`run(accessor=${accessor},args=${args}): review → ${review}`);

		// Toggle multi-file diff editor item
		if (activeEditorPane instanceof SessionChangesEditor) {
			if (review) {
				activeEditorPane.collapse(resource);
			} else {
				activeEditorPane.expand(resource);
			}
		}

		// Set the review state
		changesViewService.setChangesetFilesReviewState([resource], review);
	}
}

registerAction2(ChangesetReviewAction);
