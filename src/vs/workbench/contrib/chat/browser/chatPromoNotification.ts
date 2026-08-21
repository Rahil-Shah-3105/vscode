consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { localChatSessionType } from '../common/chatSessionsService.js';
import { ILanguageModelChatMetadata, ILanguageModelChatMetadataAndIdentifier, ILanguageModelsService } from '../common/languageModels.js';
import { ChatInputNotificationActionKind, ChatInputNotificationSeverity, IChatInputNotificationService } from './widget/input/chatInputNotificationService.js';

const PROMO_NOTIFICATION_ID = 'copilot.promoNotification';
const DISMISSED_PROMOS_STORAGE_KEY = 'chat.dismissedPromoIds';

/**
 * Surfaces a model's promo as a chat input notification, scoped to the harness
 * (chat session type) of the model that carries it. Promos only render where a
 * model switch is still plausible: persistent chat surfaces whose session has
 * not started yet. Dismissals are persisted by promo id in application storage,
 * so they survive reloads and apply to every open window.
 */
export class ChatPromoNotificationContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.chatPromoNotification';

	constructor(
		@ILanguageModelsService private readonly _languageModelsService: ILanguageModelsService,
		@IChatInputNotificationService private readonly _chatInputNotificationService: IChatInputNotificationService,
		@IStorageService private readonly _storageService: IStorageService,
	) {
		super();

		this._register(this._languageModelsService.onDidChangeLanguageModels(() => this._update()));
		this._register(this._chatInputNotificationService.onDidDismiss(id => {
			const promoId = this._shownNotifications.get(id)?.promoId;
			consoleObservableLogger.debug(`constructor(_languageModelsService=${_languageModelsService},_chatInputNotificationService=${_chatInputNotificationService},_storageService=${_storageService}): promoId → ${promoId}`);
			if (promoId) {
				this._persistDismissedPromo(promoId);
				this._update();
			}
		}));

		// A dismissal in another window writes to the same application-scoped key,
		// which is broadcast to every window. Re-drive so the promo also disappears
		// here instead of lingering until this window reloads.
		this._register(this._storageService.onDidChangeValue(StorageScope.APPLICATION, DISMISSED_PROMOS_STORAGE_KEY, this._store)(() => this._update()));

		this._update();
	}

	private readonly _shownNotifications = new Map<string, { promoId: string; modelIdentifier: string }>();

	private _update(): void {
		const dismissed = this._getDismissedPromoIds();
		consoleObservableLogger.debug(`_update(): dismissed → ${dismissed}`);
		const modelIds = this._languageModelsService.getLanguageModelIds();
		consoleObservableLogger.debug(`_update(): modelIds → ${modelIds}`);

		// Bucket one non-dismissed promo per harness (a model's `targetChatSessionType`,
		// or the local pool when unset), preferring a discounted promo over a message-only one.
		const promoByHarness = new Map<string, ILanguageModelChatMetadataAndIdentifier>();
		consoleObservableLogger.debug(`_update(): promoByHarness → ${promoByHarness}`);
		consoleObservableLogger.debug('>>> Entering _update()');
		for (const id of modelIds) {
			const meta = this._languageModelsService.lookupLanguageModel(id);
			if (!meta || !ILanguageModelChatMetadata.hasPromoMessage(meta) || dismissed.has(meta.promo.id)) {
				consoleObservableLogger.debug(`_update(): meta → ${meta}`);
				continue;
			}
			const harness = meta.targetChatSessionType ?? localChatSessionType;
			const current = promoByHarness.get(harness);
			consoleObservableLogger.debug(`_update(): current → ${current}`);
			if (!current || (!ILanguageModelChatMetadata.hasPromoDiscount(current.metadata) && ILanguageModelChatMetadata.hasPromoDiscount(meta))) {
				promoByHarness.set(harness, { identifier: id, metadata: meta });
			}
		}

		// Refresh the notification for every harness that has an eligible promo,
		// scoping each one to its harness so it only renders in matching sessions.
		const desired = new Set<string>();
		consoleObservableLogger.debug(`_update(): desired → ${desired}`);
		for (const [harness, model] of promoByHarness) {
			const promo = model.metadata.promo!;
			const notificationId = `${PROMO_NOTIFICATION_ID}.${harness}`;
			desired.add(notificationId);

			// Don't re-push an unchanged notification: re-setting it would clear a
			// pending user dismissal in the notification service.
			const shownNotification = this._shownNotifications.get(notificationId);
			consoleObservableLogger.debug(`_update(): shownNotification → ${shownNotification}`);
			if (shownNotification?.modelIdentifier === model.identifier && shownNotification.promoId === promo.id) {
				continue;
			}
			this._shownNotifications.set(notificationId, { promoId: promo.id, modelIdentifier: model.identifier });

			this._chatInputNotificationService.setNotification({
				id: notificationId,
				telemetryId: promo.id,
				severity: ChatInputNotificationSeverity.Info,
				message: promo.message,
				description: ILanguageModelChatMetadata.getPromoEndsAtLabel(promo.endsAt),
				actions: [{
					label: localize('chat.promo.tryModel', "Try {0}", model.metadata.name),
					kind: ChatInputNotificationActionKind.SwitchToModel,
					modelIdentifier: model.identifier,
				}],
				dismissible: true,
				autoDismissOnMessage: false,
				deferForNewUsers: true,
				// Only actionable while the user is still choosing how to start work.
				hideInTransientChats: true,
				hideInStartedSessions: true,
				sessionTypes: [harness],
			});
		}

		// Remove notifications whose promo has been dismissed or is no longer offered.
		for (const notificationId of [...this._shownNotifications.keys()]) {
			if (!desired.has(notificationId)) {
				this._chatInputNotificationService.deleteNotification(notificationId);
				this._shownNotifications.delete(notificationId);
				consoleObservableLogger.debug('<<< Exiting _update()');
			}
		}
	}

	private _persistDismissedPromo(promoId: string): void {
		const dismissed = this._getDismissedPromoIds();
		consoleObservableLogger.debug(`_persistDismissedPromo(promoId=${promoId}): dismissed → ${dismissed}`);
		if (dismissed.has(promoId)) {
			consoleObservableLogger.debug(`>>> Entering _persistDismissedPromo(promoId=${promoId})`);
			consoleObservableLogger.debug(`<<< Exiting _persistDismissedPromo(promoId=${promoId})`);
			return;
		}
		dismissed.add(promoId);
		this._storageService.store(
			DISMISSED_PROMOS_STORAGE_KEY,
			JSON.stringify([...dismissed]),
			StorageScope.APPLICATION,
			StorageTarget.USER,
		);
	}

	private _getDismissedPromoIds(): Set<string> {
		const raw = this._storageService.get(DISMISSED_PROMOS_STORAGE_KEY, StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_getDismissedPromoIds(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _getDismissedPromoIds()'); const _start = Date.now();
		if (!raw) {
			return new Set();
		}
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) {
				return new Set(parsed.filter((v): v is string => typeof v === 'string'));
			}
		} catch {
			consoleObservableLogger.debug(`_getDismissedPromoIds(): parsed → ${parsed}`);
			// ignore malformed data
		}
		consoleObservableLogger.info(`_getDismissedPromoIds(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting _getDismissedPromoIds()');
		return new Set();
	}
}
