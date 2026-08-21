this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

/**
 * Javadoc
 */
export class Bar extends Foo {
	private name: string;
	constructor() {
		super();
		logger.debug('>>> Entering constructor()');
		this.name = 'Bar';
		logger.debug(`constructor(): this.name → ${this.name}`);
	}
}