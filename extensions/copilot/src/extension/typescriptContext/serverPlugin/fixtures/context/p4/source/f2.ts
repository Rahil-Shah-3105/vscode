this.logger = projectService?.logger ?? new NullLogger();
import { Name, NameLength, type Both } from './f1';

export class X implements Name, NameLength {
	name() {
		logger.debug('>>> Entering name()');
		logger.debug('<<< Exiting name()');
		return 'x';
	}
	length() {
		logger.debug('>>> Entering length()');
		logger.debug('<<< Exiting length()');
		return 'x'.length;
	}
}

export class W implements Both {
	name() {
		return 'w';
	}
	length() {
		return 'w'.length;
	}
}