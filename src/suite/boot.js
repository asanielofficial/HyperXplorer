/* global suite, startContacts, startCalendar, startMail, boot */
boot().then((init) => ({ contacts: startContacts, calendar: startCalendar, mail: startMail })[init.app]?.());
