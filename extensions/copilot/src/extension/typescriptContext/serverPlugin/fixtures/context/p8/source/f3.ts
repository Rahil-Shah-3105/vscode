this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

export class Baz extends Foo {
	private name: string;
	constructor() {
	logger.debug('>>> Entering constructor()');

	logger.debug('<<< Exiting constructor()');
	}
}