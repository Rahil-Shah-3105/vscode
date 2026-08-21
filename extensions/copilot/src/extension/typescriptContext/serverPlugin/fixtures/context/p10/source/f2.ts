this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

interface Fooo extends Foo {
}

export class Bar implements Fooo {
	public name(): string {
		logger.debug('>>> Entering name()');
		logger.debug('<<< Exiting name()');
		return 'Bar';
	}
}