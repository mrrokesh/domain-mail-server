export function syncProtocolStatus() {
  const api = (process.env.STALWART_API_URL ?? 'http://127.0.0.1:8081').replace(/\/$/, '');
  const caldav = process.env.CALDAV_URL?.trim() || `${api}/dav/cal`;
  const carddav = process.env.CARDDAV_URL?.trim() || `${api}/dav/card`;
  const mailLive =
    process.env.MAIL_PLANE === 'http' &&
    Boolean(process.env.STALWART_ADMIN_TOKEN?.trim()) &&
    !(process.env.STALWART_ADMIN_TOKEN ?? '').includes('CHANGE_ME');

  return {
    caldav: {
      url: caldav,
      status: mailLive ? ('live' as const) : ('pending_mail_plane' as const),
      note: 'Use Stalwart CalDAV with the mailbox credentials issued at signup.',
    },
    carddav: {
      url: carddav,
      status: mailLive ? ('live' as const) : ('pending_mail_plane' as const),
      note: 'Use Stalwart CardDAV with the same mailbox credentials.',
    },
    imip: {
      status: mailLive ? ('live' as const) : ('pending_mail_plane' as const),
      note: 'Calendar invites are submitted through the mail plane as text/calendar attachments.',
    },
    activesync: {
      status: 'deferred' as const,
      note: 'ActiveSync/EWS remain deferred on Stalwart Community; use CalDAV/CardDAV or IMAP/SMTP.',
    },
    ews: {
      status: 'deferred' as const,
      note: 'EWS is not wired in this control plane build.',
    },
    desktopClients: {
      status: 'documented' as const,
      note: 'Configure Thunderbird/Outlook via Autoconfig /mail/config-v1.1.xml and CalDAV URLs above.',
    },
  };
}
