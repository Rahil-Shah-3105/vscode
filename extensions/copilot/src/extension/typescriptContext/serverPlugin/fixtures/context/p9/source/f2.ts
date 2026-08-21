this.logger = projectService?.logger ?? new NullLogger();
import { Foo } from './f1';

export class Bar implements Foo {
	public name(): string {
		logger.debug('>>> Entering name()');
		logger.debug('<<< Exiting name()');
		return 'Bar';
	}
}