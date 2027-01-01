# Handy Board on your own computer

A guide for people who run workshops. No server, no account, no terminal for everyday use.

> Download: [the latest release](https://github.com/handytools-it/handy-board/releases/latest). You can also build the app from the source: [DESKTOP.md](DESKTOP.md).

Handy Board for Mac and Windows is a whiteboard that lives on your computer. Your boards are files in one folder on your disk. When you want others on a board, you open it to them from your computer for as long as the workshop lasts. An AI agent installed on the same computer can work on your boards too.

- [Install](#install)
- [The first start](#the-first-start)
- [Host a workshop](#host-a-workshop)
- [The tunnel program](#the-tunnel-program)
- [Your own permanent address](#your-own-permanent-address)
- [Work with an AI agent](#work-with-an-ai-agent)
- [Copies and moving to another computer](#copies-and-moving-to-another-computer)
- [When something does not work](#when-something-does-not-work)
- [What is sent where](#what-is-sent-where)
- [New versions and removing the program](#new-versions-and-removing-the-program)

## Install

You need a Mac with an Apple chip and macOS 13 or newer, or a computer with Windows 10 or 11 (64-bit).

**The system will warn you the first time.** Apple and Microsoft show such a warning for every program whose maker does not pay for their certificate. This one is free and made after hours, so it has none. The warning does not say that something bad was found, only that the maker is unknown to them. You decide whether you trust it: the whole code is public, and you can check that your file is the one we published. If your company does not allow such programs, ask there first, or use the [demo in the browser](https://handytools.it/board/).

### Check the file (optional, one minute)

On the [download page](https://github.com/handytools-it/handy-board/releases/latest) there is a small file `SHA256SUMS.txt`. It holds a long line of letters and digits for each installer. Your file must give exactly the same line (capital and small letters do not matter).

- **Mac:** open Terminal, type `shasum -a 256 ` (with a space at the end), drag the downloaded file into the window, press Enter.
- **Windows:** open PowerShell, type `Get-FileHash ` (with a space at the end), drag the downloaded file into the window, press Enter.

If the line differs, do not open the file. Download it again from the page above.

### Mac

1. Open the downloaded `.dmg` file and drag Handy Board to Applications.
2. Open Handy Board from Applications. macOS says that it could not verify the app. Close that message.
3. Open System Settings, then Privacy & Security. Scroll down. Next to the note about Handy Board choose **Open Anyway** and confirm.

You do this once. Later the program opens like any other.

### Windows

1. Open the downloaded `.exe` file.
2. Windows may show a blue window "Windows protected your PC". Choose **More info**, then **Run anyway**.
3. Follow the installer.

## The first start

The window opens on the list of your boards. One board, "Start here", is already there: it shows the most important things in a few minutes.

- There is no signing in. Whoever opens the program on this computer is the owner.
- Your boards are saved on this computer and nobody else sees them. **Settings → This computer** shows the folder and has the button **Show the folder with boards**.
- **New board** makes an empty board or one from a template.
- Closing the window closes the program.

## Host a workshop

Open a board and click **Share**. You choose one of three things:

| Choice | Who can come in | What it needs |
| --- | --- | --- |
| **Only me** | Nobody else. This is how the program starts. | Nothing |
| **People on the same network** | People on the same Wi-Fi or in the same office | Nothing. Nothing leaves your network. |
| **Anyone with the link** | People anywhere | A tunnel: the free program from Cloudflare, or Pinggy with nothing to install, see below |

Then:

1. Wait for the green line that says the boards are open. With a tunnel this usually takes about a minute, but sometimes a quarter of an hour, so open it well before the workshop. The program checks by itself that the new address really answers, and shows the link only then. Do not switch the tunnel off while you wait: a new one gets a new address and the wait begins again.
2. Choose what guests with the link can do: view, comment or edit.
3. Click **Copy the link** and send it to your guests. For people in the room, click **Show a QR code** and let them point a phone at it.
4. Guests open the link in a browser, type a name and are on the board. They install nothing.
5. After the workshop, choose **Only me**. Guests who are still on the board are disconnected at once and nobody can come in.

Useful during a workshop:

- **Waiting room**: new people wait until you let them in.
- **Password for the links**: protects the board if the link gets into the wrong hands. Somebody who was already on the board comes back without the password and without waiting. To keep a person out, remove them.
- The list of people in the same window shows who is in. You can remove a person there.
- A green dot on the **Share** button means guests can come in. The button at the top of the list of boards shows the same, with the number of guests, and changes who can come in for all boards at once.

Things to know before you start:

- **Keep the program running.** Guests work on your computer. When you close the program, the boards close for them too. Everything they did is already saved.
- **Keep the computer awake.** While boards are open to guests, the program stops the computer from falling asleep on its own. A closed laptop lid still puts it to sleep. Plug the laptop in.
- **A link opens one board.** Guests see the board you sent them, not your list of boards.
- **With a tunnel, the address is new each time it is opened.** A link from last week does not work today. Send the link on the day of the workshop. If the tunnel has to start again in the middle of a workshop, the program tells you that the address changed.
- **With a tunnel, everything your guests do passes through the servers of Cloudflare**, under that company's terms. On the same network nothing leaves your network.
- On the same network the system firewall may ask whether Handy Board may accept incoming connections. Allow it, otherwise guests cannot reach you.

## The tunnel program

To let people in from the internet, your computer needs a way to be reached from outside. A tunnel does that without a server and without an account. Handy Board uses `cloudflared`, a small free program made by Cloudflare. Handy Board does not download it by itself: you install it once.

When you choose **Anyone with the link** and the program is missing, the Share window shows these steps and notices by itself when the program is there. You do not have to restart anything.

**Mac**, with [Homebrew](https://brew.sh): open Terminal and paste

```
brew install cloudflared
```

Mac without Homebrew: download the file for Mac from the Cloudflare page below, unpack it and move the file `cloudflared` into the folder with your boards (**Show the folder with boards**).

**Windows:**

1. Download `cloudflared-windows-amd64.exe` from the Cloudflare page below.
2. Rename it to `cloudflared.exe`.
3. Move it into the folder with your boards (**Show the folder with boards**).

The Cloudflare page with downloads: <https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/>

The first time you choose **Anyone with the link**, Handy Board asks whether to switch the tunnel on and says what it means. Then it starts the program for you and stops it when you close the boards to guests or quit.

What Cloudflare says about this kind of tunnel (a "quick tunnel", read on 30 December 2026): it is meant for trying things out, it gives a random address at `trycloudflare.com`, it handles up to 200 requests at the same moment, and it comes with no promise of availability. So use it to try things out or for a one-time meeting, and have a second way ready. For regular workshops use your own address: the link stays the same and there is no such limit.

Keep `cloudflared` up to date. Cloudflare says it supports versions released within one year of the newest one, and that older ones may stop working. On a Mac: `brew upgrade cloudflared`. On Windows: download the file again and replace the old one.

If you already use `cloudflared` for something else: Handy Board never reads or changes your own `cloudflared` settings.

**Have the link ready.** Click the button at the top of the list of boards, choose **Anyone with the link** and turn on **Connect as soon as the program starts**. The address is then ready before you need it. Guests still only get to boards you give them a link to.

**Other companies.** Under **Tunnel** you can choose another one:

- **Pinggy** needs no account and nothing to install, and is ready in seconds. It closes after 60 minutes. When `cloudflared` is installed too, Handy Board gets a Cloudflare tunnel ready in the background and moves your guests to it by themselves, in a quiet moment. The page loads once, and they stay in the same place with the same name. New people then need the new link; the old one leads to the board until Pinggy closes. Without `cloudflared` the tunnel starts again with a new address. Guests first see a warning page, and the address contains the IP number of your network.
- **ngrok** is on the list when it is installed. It needs an account. We have not tried it ourselves.

## How many people

Nobody is refused because of the size of the group. These are the sizes we recommend:

| How you share | Works well | Above that |
| --- | --- | --- |
| Same network | up to 40 people | may be unstable; the Wi-Fi decides |
| Ready-made tunnel: Cloudflare | up to 40 people | may be unstable, above all with many photos |
| Ready-made tunnel: Pinggy | up to 20 people | changes show late, photos come very slowly |
| Your own permanent address | up to 40 people | may be unstable when your upload is slow |
| Your own server | up to 40 people | still works with 200, with fewer live movements |

What changes these numbers:

- **Your upload speed.** Everything your guests see leaves through your internet. For 40 people and a board with many photos have 50 Mbit/s of upload; with 20 Mbit/s plan for 20 people, or for a slow start.
- **Large photos and PDF files.** Notes weigh almost nothing. Forty photos of 3 MB for 40 people are almost 5 GB when everybody looks at them from close up.
- **Everybody coming in at the same moment.** The board opens first, then small copies of the pictures, then the sharp ones. In a large group each person fetches fewer pictures at once, so that there is room for everybody.

If you expect more people than in the table, put the board on a server, or let people in a few minutes before the start.

### Tried with real tunnels

We tried it on 31 December 2026 with simulated guests, a third of them changing something all the time. The board ran on a Mac in Poland and on a Windows computer in the United States.

| | Cloudflare | Pinggy |
| --- | --- | --- |
| 20 people | all stayed; a change shows after less than 0.1 s, across the ocean after 0.2 s | all stayed; usually 0.1 to 0.5 s, at times 1 to 2 s |
| 30 people | the same | all stayed; at times 5 to 7 s |
| 40 people | the same | not tried |
| A 3 MB photo for 20 people | 1 to 4 s | about 18 s |

Handy Board itself used 1 to 2 percent of one processor core. The upload speed of your internet matters much more. Cloudflare is the one for a workshop; Pinggy is for showing something quickly to a few people. Add large photos before the meeting.

### Everybody at the same moment, on a large board

This part is simulated, not tried on a real tunnel. On 1 January 2027 we put a pretend tunnel in front of the board on one Mac: at most 200 requests at once, a limited upload and a small delay. The board had 3400 elements, 40 photos of about 3 MB and a page of a PDF. Everybody opened the link within two seconds. The time is for the last person:

| | The board is there | All pictures, small copies |
| --- | --- | --- |
| 20 people, 20 Mbit/s of upload | 8 s | 26 s |
| 20 people, 50 Mbit/s | 4 s | 13 s |
| 40 people, 20 Mbit/s | 10 s | 47 s |
| 40 people, 50 Mbit/s | 5 s | 21 s |
| 60 people, 50 Mbit/s | 7 s | 29 s |

Nobody was refused or dropped, and the people already working saw each other's changes within half a second, at times after 0.7 s. Sharp versions of all 40 photos take longer: for 20 people about a minute at 50 Mbit/s, for 40 people more than a minute and a half. When the connection broke for everybody at once, all came back, most within a few seconds, the last after half a minute.

The sizes in the first table follow from both: what we tried with real tunnels and this simulation. A group on the same Wi-Fi and your own address were not tried with 40 real people.

## Your own permanent address

Worth setting up once if you host often. Compared with the ready-made tunnels:

| | Ready-made tunnel | Your own address |
| --- | --- | --- |
| The link | new at every start | always the same |
| Ready | Pinggy in seconds, Cloudflare sometimes after many minutes | in seconds |
| Time limit | Pinggy 60 minutes | none |
| Speed | - | the same as the free Cloudflare address |
| Warning page for guests | with Pinggy | none |
| What you need | nothing or one program | a domain in a free Cloudflare account, one confirmation |

**Which domain.** It has to be managed by Cloudflare: you add it to your account there and change its name servers at the company where you bought it. Every record of that domain then lives at Cloudflare, so check that the ones for your website and e-mail were copied before you switch. If other things depend on your domain, a separate cheap domain just for this is safer.

**The quickest way** is a domain bought at Cloudflare itself: it is managed there from the start, so you can skip the next part. On 30 December 2026 the cheapest endings cost about 5 dollars a year. Look at the price of the second year too.

**Moving a domain you have to Cloudflare**, in this order:

1. Write down the name servers and records you have now. With them you can go back at any time.
2. At the company where you bought the domain, see whether DNSSEC is on. If it is, turn it off and wait a day. Skipping this makes the whole domain stop working for a while.
3. In Cloudflare add the domain with the free plan and check the list of records it found.
4. Cloudflare shows two name servers. Put them in place of the present ones at the company where you bought the domain. Cloudflare sends an e-mail when the domain is active.

To go back, put the old name servers in again and turn DNSSEC on.

**Connect it once.** You need `cloudflared` on this computer (see above). Then, in Handy Board:

1. Press the button at the top of the list of boards and open **A permanent address in your own domain**.
2. Type the address, for example `board.example.com`, and press **Connect with Cloudflare**.
3. A page of Cloudflare opens in the browser. Click the name of your domain in the table. Only then the **Authorize** button appears: press it.

The program makes the tunnel and the address and starts the tunnel by itself. A new address needs a certificate from Cloudflare first. We waited about four minutes with a domain bought the same day (30 December 2026); until then the window says that it is being prepared.

**Before a workshop** choose **Anyone with the link**. That is all.

Good to know:

- The consent you gave on the Cloudflare page is used once and then deleted from this computer. The program keeps only the key of its own tunnel, in the folder `cloudflare` inside the folder with your boards. Keep that folder to yourself.
- If the address already leads somewhere else, the program changes nothing until you say so.
- **Disconnect the address** makes this computer forget it. The tunnel and the address stay in your Cloudflare account, where you can delete them.
- On another computer connect the same address again there. The address leads to one computer at a time.

**If you would rather run the tunnel yourself**, with any provider, start it so that it leads to `http://127.0.0.1:34730` (if another program holds that port, Handy Board takes the next free one and shows its address), then open **I run the tunnel myself**, enter the address and save. Handy Board gives out links with it and checks that it leads here.

## Work with an AI agent

An agent installed on this computer, for example Claude Code, can read your boards, add notes, group them, build a board from a description or summarise a workshop. It uses its own subscription or key. Handy Board needs no AI key for this.

1. Open a board, click **AI**, then **Invite an agent**. The window **Work with an agent** opens.
2. Pick your agent's program. The window shows one or two lines to copy. Paste them where it says: into a terminal or into that program's settings file.
3. The agent's program asks for access. A question appears in the Handy Board window: choose what the agent may do (only read, propose changes, or change at once) and on which boards.
4. Copy the text under **2. Tell the agent** and paste it to your agent. The agent joins the board like a participant. From then on you write to it in the AI panel of the board.

The lines for each program, with the address the program shows on your computer (normally `http://127.0.0.1:34730/mcp`):

| Program | What to do | To remove it |
| --- | --- | --- |
| Claude Code | `claude mcp add --transport http --scope user handy-board http://127.0.0.1:34730/mcp`, then `claude mcp login handy-board` | `claude mcp remove handy-board` |
| Codex | Add to `~/.codex/config.toml`: `[mcp_servers.handy-board]` and under it `url = "http://127.0.0.1:34730/mcp"`, then `codex mcp login handy-board` | Delete the same lines |
| Cursor | Add to `~/.cursor/mcp.json`: `{"mcpServers": {"handy-board": {"url": "http://127.0.0.1:34730/mcp"}}}` | Delete the same lines |
| VS Code | Run the command "MCP: Open User Configuration" and add `{"servers": {"handy-board": {"type": "http", "url": "http://127.0.0.1:34730/mcp"}}}` | Delete the same lines |
| Antigravity CLI | `agy mcp add --type http handy-board http://127.0.0.1:34730/mcp`, then type `/mcp` in the program, pick handy-board and choose "Authenticate" | `agy mcp remove handy-board` |
| Another program | Any program that speaks MCP over Streamable HTTP: give it the address. If it cannot ask for access by itself, click **create a token** in the window. | In that program |

**Claude Desktop** cannot be connected to boards on your computer: it reaches custom connectors through the servers of Anthropic, and those cannot see your computer. Use Claude Code, which works with the same account.

Good to know:

- **You do not have to write in the AI panel.** You can stay in the agent's own window and give it work there. While it works, the board shows its cursor with its name and its picture among the people, and it can leave comments. After about half a minute without work it disappears from the list of people and comes back with the next change.
- **Connected programs** in the same window shows who has access, whether it is working now and when it was last seen. The bin next to a name takes the access away at once.
- Handy Board never changes the settings of other programs. It only shows lines to copy. Removing the entry from the agent's program is up to you; the table says how.
- **An agent connects only from this computer.** While a tunnel is on, the agent keeps working. Your guests, also those who come through the tunnel, can reach neither the agent's address nor the question about access, tokens or settings.
- The last 30 changes of agents to elements are listed in **AI → AI changes** and can be undone. Comments, new boards and a workshop plan are not on that list.
- A first thing to say without joining a board: "List my boards from the handy-board server and tell me briefly what is on them."

## Copies and moving to another computer

**Settings → This computer → Save a copy of all boards** saves one `.zip` file with your boards and their pictures. The same is in the menu File. If something was too large to fit (more than 150 MB of files on one board), the file `READ ME.txt` inside says what is missing.

To get boards back, on this or another computer: on the list of boards click **Import file** and pick the `.zip` file. Each board comes back as a new board. This also works in a Handy Board that runs on a server, as long as one board with its pictures stays under about 50 MB.

The copy also holds comments and workshop plans. It does not hold boards from the trash, saved versions, votes, settings or connected agents. A complete copy is the whole folder: click **Show the folder with boards**, close the program, and copy the folder. On the other computer put it in the same place before the first start:

- Mac: `~/Library/Application Support/Handy Board`
- Windows: `%APPDATA%\Handy Board`

## When something does not work

The **Share** window always says in one line whether guests can come in and, if not, why.

| What you see | What to do |
| --- | --- |
| "This computer has no tunnel program yet." | Install `cloudflared` as shown in the window. The window notices it by itself. |
| "Opening the tunnel" for more than a minute, or a note that the new address is not visible yet. | Wait and leave the tunnel on. Cloudflare sometimes publishes new addresses many minutes late. In a hurry, invite people on the same network. |
| "The tunnel is not working: this computer is offline, or the network blocks the tunnel." | Check the internet. Some office and hotel networks block tunnels: share the internet from a phone, then click **Try again**. |
| "The service refused because it got too many requests." | Wait a few minutes, then click **Try again**. |
| "The connection to the tunnel was lost. Reconnecting." | Nothing. This happens after a change of network or when the computer wakes up. Guests come back by themselves. |
| "The address has changed." | The old link no longer works. Click **Copy the link** and send the new one. |
| "The tunnel program is running, but the address for guests does not answer." | The tunnel company gave an address that leads nowhere. Click **Try again** to get a new one. If it keeps happening, update the tunnel program: on a Mac `brew upgrade cloudflared`, on Windows download the file again. Cloudflare supports only versions from the last year. Until then, invite guests on the same network. |
| A guest on the same network cannot open the link | Check that the guest is on the same Wi-Fi, not on a guest network or mobile data. Allow incoming connections when the system firewall asks. Some networks keep devices apart: use the tunnel then. |
| "People on the same network" cannot be chosen | The computer is not on any network now. |
| Guests see "The boards on this computer are closed to guests right now." | You chose **Only me**, or the program was restarted. Open the boards again and, with a tunnel, send the new link. |
| The agent's program says it cannot connect | Handy Board has to be running. Check that the address in the agent's program is the one shown in **Work with an agent**. |
| The agent's program waits for access | Look at the Handy Board window: the question is there. |
| "The boards could not be opened" at the start | Close the program and start it again. Your boards are safe. The window names a file with details, `app.log`. |

The computer fell asleep during a workshop? Wake it. On the same network guests reconnect by themselves. A tunnel reconnects too; if it had to start again, you get a new address and the program tells you.

## What a guest can and cannot do

- A guest gets the one board they have a link to, with the rights of that link. They cannot reach your other boards, your files, your settings, your AI keys or your agents.
- The way in is open only while you keep it open. **Only me**, or closing the program, closes it for everybody. If the program crashes or is ended by force, the tunnel ends with it within a few seconds.
- You can show a guest out from the list of people, set a password for the link, and let new people wait until you let them in.
- The company that runs the tunnel can technically see what passes through it. In the same network (Wi-Fi) the connection is not encrypted, so use it in networks you trust, not in a café.
- Give the right to edit only to people you trust with that board: they can change and delete what is on it. The version history brings it back.

## What is sent where

- **Nobody can reach your boards until you open them to guests.** There is no account, no statistics, no "phone home". The program connects to the internet only for what you do yourself: the points below.
- **People on the same network:** guests talk to your computer directly, inside your network.
- **Anyone with the link:** everything guests do passes through the servers of the company that runs the tunnel (Cloudflare, Pinggy or another one you chose), which is technically able to read it. Do not use it for content that must not leave your organisation.
- **Links pasted on a board:** the program fetches the title and picture of the page to make a card. A video from YouTube loads only after a click.
- **The built-in assistant**, if you add an AI key yourself, sends the board's content to the AI service you chose. An agent you connect yourself sends what it reads to its own maker.
- **The program does not check for new versions** and downloads nothing by itself.

## New versions and removing the program

New versions are on handytools.it. Download the new file and install it over the old one. Your boards stay.

To remove the program, move it to the Trash on a Mac, or use "Add or remove programs" on Windows. The folder with your boards stays in place. Delete it yourself if you no longer want the boards.
