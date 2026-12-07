# SafeMitra AI

SafeMitra is a local Node.js application with an SQLite database for user accounts and emergency contacts.

## Run locally

Install Node.js 24 or later. Then use Terminal:

```bash
cd /Users/mrinmoydas/Documents/Women_Safety_Project
npm start
```

Open http://127.0.0.1:3000 in your browser. Press `Ctrl + C` in Terminal to stop the server.

## Open on a phone connected to the same Wi-Fi

Start the network version:

```bash
npm run start:network
```

On the Mac, run `ipconfig getifaddr en0` to find its Wi-Fi address. On the phone, open `http://YOUR_MAC_IP:3000` (for example, `http://192.168.1.25:3000`). If it does not open, allow incoming connections for Node.js in the Mac firewall and make sure the phone is not using mobile data or a guest Wi-Fi network.

The database is created automatically at `data/safemitra.db` the first time you start the app.

## Features

- One-page safety dashboard
- Account registration and login using the local SQLite database
- Passwords stored as salted hashes
- Emergency contacts stored separately for each registered user
- Browser location lookup with a Google Maps link
- SOS demo action

This is a local demonstration. SOS does not send real emergency alerts or contact emergency services.
