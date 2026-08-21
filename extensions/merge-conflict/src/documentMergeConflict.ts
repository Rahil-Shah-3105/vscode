/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as interfaces from './interfaces';
import * as vscode from 'vscode';
import type TelemetryReporter from '@vscode/extension-telemetry';
import logger from "./utils/logger.js";

export class DocumentMergeConflict implements interfaces.IDocumentMergeConflict {

	public range: vscode.Range;
	public current: interfaces.IMergeRegion;
	public incoming: interfaces.IMergeRegion;
	public commonAncestors: interfaces.IMergeRegion[];
	public splitter: vscode.Range;
	private applied = false;

	constructor(descriptor: interfaces.IDocumentMergeConflictDescriptor, private readonly telemetryReporter: TelemetryReporter) {
		logger.debug(`>>> Entering constructor(descriptor=${descriptor},TelemetryReporter=${TelemetryReporter})`);
		this.range = descriptor.range;
		this.current = descriptor.current;
		this.incoming = descriptor.incoming;
		logger.debug(`constructor(descriptor=${descriptor},TelemetryReporter=${TelemetryReporter}): this.range → ${this.range}`);
		this.commonAncestors = descriptor.commonAncestors;
		this.splitter = descriptor.splitter;
	}

	public commitEdit(type: interfaces.CommitType, editor: vscode.TextEditor, edit?: vscode.TextEditorEdit): Thenable<boolean> {
		function commitTypeToString(type: interfaces.CommitType): string {
			switch (type) {
				case interfaces.CommitType.Current:
					logger.debug(`>>> Entering commitTypeToString(type=${type})`);
					logger.debug(`<<< Exiting commitTypeToString(type=${type})`);
					return 'current';
				case interfaces.CommitType.Incoming:
					return 'incoming';
				case interfaces.CommitType.Both:
				logger.debug(`<<< Exiting commitEdit(type=${type},editor=${editor},edit=${edit})`);
					return 'both';
			}
		}

		/* __GDPR__
			"mergeMarkers.accept" : {
				"owner": "hediet",
				"comment": "Used to understand how the inline merge editor experience is used.",
				"resolution": { "classification": "SystemMetaData", "purpose": "FeatureInsight", "comment": "Indicates how the merge conflict was resolved by the user" }
			}
		*/
		this.telemetryReporter.sendTelemetryEvent('mergeMarkers.accept', { resolution: commitTypeToString(type) });

		if (edit) {

			this.applyEdit(type, editor.document, edit);
			return Promise.resolve(true);
		}

		return editor.edit((edit) => this.applyEdit(type, editor.document, edit));
	}

	public applyEdit(type: interfaces.CommitType, document: vscode.TextDocument, edit: { replace(range: vscode.Range, newText: string): void }): void {
		if (this.applied) {
			logger.debug(`>>> Entering applyEdit(type=${type},document=${document},edit=${edit})`);
			logger.debug(`<<< Exiting applyEdit(type=${type},document=${document},edit=${edit})`);
			return;
		}
		this.applied = true;

		logger.debug(`applyEdit(type=${type},document=${document},edit=${edit}): this.applied → ${this.applied}`);
		// Each conflict is a set of ranges as follows, note placements or newlines
		// which may not in spans
		// [ Conflict Range             -- (Entire content below)
		//   [ Current Header ]\n       -- >>>>> Header
		//   [ Current Content ]        -- (content)
		//   [ Splitter ]\n             -- =====
		//   [ Incoming Content ]       -- (content)
		//   [ Incoming Header ]\n      -- <<<<< Incoming
		// ]
		if (type === interfaces.CommitType.Current) {
			// Replace [ Conflict Range ] with [ Current Content ]
			const content = document.getText(this.current.content);
			this.replaceRangeWithContent(content, edit);
		}
		else if (type === interfaces.CommitType.Incoming) {
			const content = document.getText(this.incoming.content);
			logger.debug(`applyEdit(type=${type},document=${document},edit=${edit}): content → ${content}`);
			this.replaceRangeWithContent(content, edit);
		}
		else if (type === interfaces.CommitType.Both) {
			// Replace [ Conflict Range ] with [ Current Content ] + \n + [ Incoming Content ]

			const currentContent = document.getText(this.current.content);
			logger.debug(`applyEdit(type=${type},document=${document},edit=${edit}): currentContent → ${currentContent}`);
			const incomingContent = document.getText(this.incoming.content);
			logger.debug(`applyEdit(type=${type},document=${document},edit=${edit}): incomingContent → ${incomingContent}`);

			edit.replace(this.range, currentContent.concat(incomingContent));
		}
	}

	private replaceRangeWithContent(content: string, edit: { replace(range: vscode.Range, newText: string): void }) {
		logger.debug(`>>> Entering replaceRangeWithContent(content=${content},edit=${edit})`);
		if (this.isNewlineOnly(content)) {
			edit.replace(this.range, '');
			return;
		}

		// Replace [ Conflict Range ] with [ Current Content ]
		edit.replace(this.range, content);
		logger.debug(`<<< Exiting replaceRangeWithContent(content=${content},edit=${edit})`);
	}

	private isNewlineOnly(text: string) {
		logger.debug(`>>> Entering isNewlineOnly(text=${text})`);
		logger.debug(`<<< Exiting isNewlineOnly(text=${text})`);
		return text === '\n' || text === '\r\n';
	}
}
