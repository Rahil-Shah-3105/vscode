/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "../utils/logger.js";
import { PreviewStatusBarEntry } from '../ownedStatusBarEntry';


export class SizeStatusBarEntry extends PreviewStatusBarEntry {

	constructor() {
		super('status.imagePreview.size', vscode.l10n.t("Image Size"), vscode.StatusBarAlignment.Right, 101 /* to the left of editor status (100) */);
		logger.debug('>>> Entering constructor()');
		logger.debug('<<< Exiting constructor()');
	}

	public show(owner: unknown, text: string) {
		logger.debug(`>>> Entering show(owner=${owner},text=${text})`);
		this.showItem(owner, text);
		logger.debug(`<<< Exiting show(owner=${owner},text=${text})`);
	}
}
