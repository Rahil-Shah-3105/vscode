consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '../../../../base/common/lifecycle.js';
import { Comment } from '../../../../editor/common/languages.js';
import { IMenu, IMenuActionOptions, IMenuCreateOptions, IMenuService, MenuId, MenuItemAction, SubmenuItemAction } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';

export class CommentMenus implements IDisposable {
	constructor(
		@IMenuService private readonly menuService: IMenuService
	) { }

	getCommentThreadTitleActions(contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentThreadTitleActions(contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentThreadTitleActions(contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentThreadTitle, contextKeyService);
	}

	getCommentThreadActions(contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentThreadActions(contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentThreadActions(contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentThreadActions, contextKeyService);
	}

	getCommentEditorActions(contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentEditorActions(contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentEditorActions(contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentEditorActions, contextKeyService);
	}

	getCommentThreadAdditionalActions(contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentThreadAdditionalActions(contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentThreadAdditionalActions(contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentThreadAdditionalActions, contextKeyService, { emitEventsForSubmenuChanges: true });
	}

	getCommentTitleActions(comment: Comment, contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentTitleActions(comment=${comment},contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentTitleActions(comment=${comment},contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentTitle, contextKeyService);
	}

	getCommentActions(comment: Comment, contextKeyService: IContextKeyService): IMenu {
		consoleObservableLogger.debug(`>>> Entering getCommentActions(comment=${comment},contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentActions(comment=${comment},contextKeyService=${contextKeyService})`);
		return this.getMenu(MenuId.CommentActions, contextKeyService);
	}

	getCommentThreadTitleContextActions(contextKeyService: IContextKeyService) {
		consoleObservableLogger.debug(`>>> Entering getCommentThreadTitleContextActions(contextKeyService=${contextKeyService})`);
		consoleObservableLogger.debug(`<<< Exiting getCommentThreadTitleContextActions(contextKeyService=${contextKeyService})`);
		return this.getActions(MenuId.CommentThreadTitleContext, contextKeyService, { shouldForwardArgs: true });
	}

	private getMenu(menuId: MenuId, contextKeyService: IContextKeyService, options?: IMenuCreateOptions): IMenu {
		consoleObservableLogger.debug(`>>> Entering getMenu(menuId=${menuId},contextKeyService=${contextKeyService},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getMenu(menuId=${menuId},contextKeyService=${contextKeyService},options=${options})`);
		return this.menuService.createMenu(menuId, contextKeyService, options);
	}

	private getActions(menuId: MenuId, contextKeyService: IContextKeyService, options?: IMenuActionOptions): Array<MenuItemAction | SubmenuItemAction> {
		consoleObservableLogger.debug(`>>> Entering getActions(menuId=${menuId},contextKeyService=${contextKeyService},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting getActions(menuId=${menuId},contextKeyService=${contextKeyService},options=${options})`);
		return this.menuService.getMenuActions(menuId, contextKeyService, options).map((value) => value[1]).flat();
	}

	dispose(): void {
	consoleObservableLogger.debug('>>> Entering dispose()');

	consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
