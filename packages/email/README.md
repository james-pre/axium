# Axium Email

This is a plugin for sending and receiving email using Axium.

Users get an address based on their username and the configured domain (e.g. `jane@example.com`),
derived from the server's `origin`. Mail between users on the same server is delivered internally.
External mail is received by the plugin's built-in SMTP listener.

Outbound delivery is handled by `@axium/server`: mail is sent using a configured relay,
or delivered directly to the recipient's mail server if no relay is configured.

Received messages are checked with SPF, DKIM, DMARC and ARC. Messages and their attachments are stored together in the database,
before the sending server is told that they were accepted. `postmaster@` and `abuse@` are delivered to all admins.

If `@axium/storage` is installed, attachments can be saved to and added from Files.

If `@axium/calendar` is installed, people outside the server can be invited to events by email. Their answers update the event, and invitations from other calendar services can be answered from the message.

Users can also connect accounts on other mail servers, see [External accounts](#external-accounts).

## Setup

1. Generate a DKIM key: `axium dkim-keygen` (writes to `email.dkim.key_file`, or pass `--out`).
2. Create the DNS records printed by `axium email dns` (MX, SPF, DKIM, DMARC).
3. Make sure port 25 is reachable from the internet for receiving.
4. If your host can't send on port 25 directly (most residential and many cloud IPs), configure `email.relay` in the main config.

## Configuration

Outbound sending is configured in the main Axium config under `email`:

```jsonc
{
	"email": {
		"enabled": true,
		// If no host is set, mail is delivered directly to the recipient's MX
		"relay": { "host": "", "port": 587, "user": "", "pass": "", "secure": false },
		"dkim": { "selector": "axium", "key_file": "" },
	},
}
```

Inbound receiving is configured on the plugin (`@axium/email`):

```jsonc
{
	"inbound": {
		"enabled": true,
		"port": 25,
		"max_size": 25000, // in KB
		// What to do with messages that aren't from the domain they claim to be from:
		// "policy" follows the domain's DMARC policy, which can be to refuse them,
		// "spam" puts them in spam, and "inbox" only shows a warning
		"spoofed": "policy",
		"max_clients": 50,
		// Deliver messages to addresses that nobody has to all admins, or only to `username`
		"catch_all": { "enabled": false, "username": "" },
		// Override the web SSL certificate for STARTTLS
		"ssl_key": "",
		"ssl_cert": "",
	},
	"limits": {
		"user_size": 0, // Mailbox size in MB, 0 for no limit
		"attachments_size": 18000, // Attachments of a sent message, in KB
	},
	"trash_duration": "P30D", // How long messages stay in trash and spam, "PT0S" to keep them
	"accounts": {
		"user_max": 10, // External accounts per user
		"user_size": 0, // Imported messages per user in MB, 0 for no limit
		"max_connections": 100, // Accounts connected at once, others take turns
		"interval": "PT5M", // How often everything other than the inbox is checked
		// Loopback, private and other reserved addresses that can be connected to
		"allowed_addresses": [],
	},
}
```

## External accounts

Users can connect accounts on other servers in the settings of Email, using IMAP to receive messages and SMTP to send them.
Admins can turn this off with the `email-external-accounts` feature.

The server stays connected to each account. Existing messages are imported, starting with the newest ones,
and new ones appear as soon as they arrive. Reading, starring, moving, labeling and deleting messages is synced both ways.
Folders of the other server that Axium doesn't have become labels. If something changes in both places at once, the change made in Axium wins.

- Messages from an account's address are sent through its SMTP server. They are added to its sent messages if the server doesn't do that itself.
- Each account can be part of the combined mailbox or have its own.
- Messages deleted forever in Axium are also deleted on the other server, unless that is turned off for the account.
- `trash_duration` doesn't apply to external accounts, since their servers have their own rules.
- Removing an account only deletes its messages from Axium.
- Labels in Axium are only synced if the other server lets them be created as folders. Deleting a label never changes messages on the other server.
- Devices that keep messages for offline use only keep the newest ones of each account. Older ones are loaded when needed.

Passwords are encrypted with a key that is stored with the other secrets of the server.

### Servers on the same computer or network

Users can choose which server to connect to, so only public addresses are allowed by default.
To use a mail server or bridge that runs on the Axium server itself or in your network, add its addresses to `allowed_addresses`:

```jsonc
"allowed_addresses": ["127.0.0.1:1143", "127.0.0.1:1025", "[::1]:1143", "192.168.1.0/24"]
```

An entry can have a port, which is recommended for loopback addresses so that users can't reach anything else.

Connections always use TLS or STARTTLS. If a server has a self-signed certificate, users are shown its fingerprint
and can choose to trust that certificate.

## CLI

- `axium dkim-keygen`: generate a DKIM signing key.
- `axium email dns`: print the DNS records you need to create.
- `axium email queue`: inspect the outbound queue (`--retry` to retry failed messages).
- `axium email accounts`: count external accounts by whether they are imported and what is wrong with them. It doesn't show whose they are.
