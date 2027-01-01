# Who can do what on a board

Every function of a board: who may use it, when, and where to find it. The tables are written from the lists the tests run on (`tests/who.ts`, `tests/who-server.ts`), so do not change them here: change the list and run `npx tsx tests/who-doc.ts`. A new button, key, tool, address or setting without a line in the list fails the tests.

There are 134 functions here.

## The rule

Editing the content and leading the meeting are two rights. **Who leads**: the owner of the board and its co-hosts; on a board of a space the people who manage it. They start and end what everybody sees at once: a timer, a vote, a question, the wheel, the plan, private writing, covers, slides for everybody, bringing everybody to one place. They also change what belongs to the board as a whole: its name, picture and background, and going back to an old version. **Who edits** writes, draws, moves and deletes, and takes part: votes, answers, raises a hand, reacts, joins the slides. The server keeps this rule, also for a message made by hand, for agents and for the HTTP API. There is no switch that lets everybody who edits lead: the owner makes a person a co-host with one click in the list of people.

## The people

| Column | Who it is |
|---|---|
| Leads | The owner of the board. On a board of a space: a lead of the space, or a person who was given "Manages" on it. Such a board has no owner of its own |
| Co-host | Somebody the owner or another co-host gave this to, with an account or with a link. They do everything in the column Leads. Only the owner puts the board in the trash, hands it over and moves it to a space, and agents of a co-host keep the rights the person had before, so they do not lead. Adding people by e-mail and AI need an account, as for everybody |
| Edits | A person with an account who was given "Edit", and people of the space, unless the board says otherwise |
| Comments | A person with an account who was given "Comment" |
| Looks | A person with an account who was given "View" |
| Guest edits, comments, looks | Somebody who came with a link and gave only a name |
| Demo | A demo account on a board of its own. It manages the board, with a few exceptions |
| Staff | The owner of the server or a person with a role on it, without access to the board. **They cannot open it.** `demo` means: only on a board of the demo, where they may look and are shown as "Demo host" |
| Agent | An agent of a person who edits. See [Agents](#agents) |

A person of a space gets what the board says about people of the space: View, Comment or Edit (the usual). They then have the rights in that column. The owner of the server can step into a space; that is written down, everybody sees it, and until they step out they manage its boards, only without their agents.

A person with an account who opens a link of a board has the rights of the link and the column with an account, but cannot bring an agent.

| Sign | What it means |
|---|---|
| yes | may do it |
| own | only with what this person wrote |
| began | only whoever began it, and whoever leads the board |
| – | may not, and has no button for it |

## Looking and moving around

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Open the board | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| Load the page again after the program on the server was updated | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Close the app on a computer while a change on the board has not reached the program yet | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Move the view | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Zoom | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Show everything, or what is selected | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Small map of the board | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Select an element | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Select several elements | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Search the board | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| List of elements, to read and jump | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| Follow a person | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Hide the cursors of others for oneself | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Make the side panel wider | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Show names beside the tools | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Help, shortcuts, about the program | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Settings | yes | yes | yes | yes | – | – | – | yes | demo | – |
| Open a link that an element carries | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Open a link card, play a film | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Read a PDF on a big screen, search in it, save it | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Open the board | address of the board, list of boards, or a link | not when shown out, in the waiting room, or after the link was switched off | on the server |
| Load the page again after the program on the server was updated | bar at the bottom of the board, shown when the server was updated while the page was open | what is being written is put down and sent first; never a window of the browser | long-life.ts: a page left open over an update says that it should be refreshed, and loses nothing |
| Close the app on a computer while a change on the board has not reached the program yet | closing the window of the app asks in its own words; in a browser the browser itself asks "Leave this page?" | only while a change waits: made without a connection, or sent and not confirmed yet; never otherwise | e2e-desk.ts: closing the window with a change that has not reached the program asks first; e2e.ts: closing the tab asks only while something is unsent |
| Move the view | wheel, middle button, drag an empty place with Pan; keys: `Space + drag, H`; phone: one finger on an empty place |  | done in the browser |
| Zoom | Ctrl + wheel, buttons in the corner; keys: `Ctrl + =, Ctrl + -, Ctrl + 0`; phone: two fingers; the buttons are hidden |  | done in the browser |
| Show everything, or what is selected | button in the corner; keys: `Shift + 1, Shift + 2` |  | done in the browser |
| Small map of the board | button in the corner; drag on the map; **phone: not there** |  | done in the browser |
| Select an element | click; keys: `V, Tab through the list` |  | done in the browser |
| Select several elements | Shift + click, or drag a box from an empty place; keys: `Ctrl + A`; **phone: not there** |  | done in the browser |
| Search the board | magnifier in the top bar; keys: `Ctrl + F, Enter, Shift + Enter`; phone: Board menu → Search |  | done in the browser |
| List of elements, to read and jump | Board menu → List of elements; keys: `O` |  | done in the browser |
| Follow a person | people in the top bar → name |  | done in the browser |
| Hide the cursors of others for oneself | people in the top bar | the button is there only when somebody else is on the board | done in the browser |
| Make the side panel wider | drag its left edge; keys: `arrows on the edge`; **phone: not there** |  | done in the browser |
| Show names beside the tools | bottom of the left bar; **phone: not there** |  | done in the browser |
| Help, shortcuts, about the program | Board menu; keys: `?` |  | done in the browser |
| Settings | bottom of the left bar |  | done in the browser |
| Open a link that an element carries | bar over the selection |  | done in the browser |
| Open a link card, play a film | button on the card | a film plays only after a click | e2e.ts: a film plays only after a click (as the owner) |
| Read a PDF on a big screen, search in it, save it | button under the PDF |  | done in the browser |

## Taking the board along

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Download a PDF | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Download PNG, SVG, Markdown, JSON | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Copy selected elements to the clipboard | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Download a PDF | Board menu → PDF | covered things stay covered | done in the browser |
| Download PNG, SVG, Markdown, JSON | Board menu | text under covers goes only to people who edit, and only into Markdown and JSON; at most 40 downloads a minute | on the server |
| Copy selected elements to the clipboard | bar over the selection, or the keyboard; keys: `Ctrl + C`; phone: for people who edit: the bar | the button is only for people who edit; the keyboard works for everybody. A covered frame or table, with what lies on it, is copied only by who leads | done in the browser |

## Talking to each other

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Send a reaction that floats up | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Raise and lower the own hand | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Lower the hands of others | yes | – | – | – | – | – | – | yes | – | – |
| Read the comments | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| Comment on an element | yes | yes | yes | – | yes | yes | – | yes | – | yes |
| Answer in a thread | yes | yes | yes | – | yes | yes | – | yes | – | yes |
| Close and open a thread | yes | yes | yes | – | yes | yes | – | yes | – | yes |
| Correct and delete an own comment | own | own | own | – | own | own | – | own | – | – |
| Delete a whole thread | yes | began | began | – | began | began | – | yes | – | – |
| Move a comment | own | own | own | – | own | own | – | own | – | – |
| React to a note with an emoji | yes | yes | yes | – | yes | yes | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Send a reaction that floats up | smile in the top bar; phone: people who lead: Workshop menu |  | done in the browser, seen by another person |
| Raise and lower the own hand | hand in the top bar; phone: people who lead: Workshop menu |  | done in the browser, seen by another person |
| Lower the hands of others | queue on the right |  | done in the browser, seen by another person |
| Read the comments | Comments in the top bar, or a bubble on the board |  | done in the browser |
| Comment on an element | bar over the selection; keys: `C` | not a covered element that belongs to somebody writing in private | done in the browser, seen by another person |
| Answer in a thread | the bubble, or the Comments panel |  | done in the browser, seen by another person |
| Close and open a thread | the bubble, or the Comments panel |  | done in the browser, seen by another person |
| Correct and delete an own comment | in the thread |  | done in the browser, seen by another person |
| Delete a whole thread | in the thread |  | done in the browser, seen by another person |
| Move a comment | drag the bubble | people who edit move any comment | done in the browser, seen by another person |
| React to a note with an emoji | point at a note; phone: tap a note | only sticky notes, and not hidden ones | done in the browser, seen by another person |

## Adding

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Sticky note | yes | yes | – | – | yes | – | – | yes | – | yes |
| Text | yes | yes | – | – | yes | – | – | yes | – | yes |
| Shape | yes | yes | – | – | yes | – | – | yes | – | yes |
| Connector and free line | yes | yes | – | – | yes | – | – | yes | – | yes |
| Pen, highlighter, eraser | yes | yes | – | – | yes | – | – | yes | – | – |
| Frame | yes | yes | – | – | yes | – | – | yes | – | yes |
| Task card | yes | yes | – | – | yes | – | – | yes | – | yes |
| Table | yes | yes | – | – | yes | – | – | yes | – | yes |
| Document | yes | yes | – | – | yes | – | – | yes | – | yes |
| Question: a choice, words or a scale | yes | – | – | – | – | – | – | yes | – | – |
| Sticker | yes | yes | – | – | yes | – | – | yes | – | yes |
| Element of a plugin | yes | yes | – | – | yes | – | – | yes | – | yes |
| Picture, GIF, PDF | yes | yes | – | – | yes | – | – | yes | – | – |
| Link card or film | yes | yes | – | – | yes | – | – | yes | – | yes |
| Template | yes | yes | – | – | yes | – | – | yes | – | yes |
| Diagram or list from text | yes | yes | – | – | yes | – | – | yes | – | yes |
| Paste elements, text, lists, tables, pictures | yes | yes | – | – | yes | – | – | yes | – | – |
| New branch or sibling of a diagram | yes | yes | – | – | yes | – | – | yes | – | – |
| Put an element in the middle without a mouse | yes | yes | – | – | yes | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Sticky note | left bar, then click; keys: `N, double click on an empty place` |  | done in the browser, seen by another person |
| Text | left bar; keys: `T` |  | done in the browser, seen by another person |
| Shape | left bar; keys: `S` |  | done in the browser, seen by another person |
| Connector and free line | left bar; or drag from the dots around an element; keys: `L, R` |  | done in the browser, seen by another person |
| Pen, highlighter, eraser | left bar; keys: `P, M, E` | the eraser leaves locked things alone | done in the browser, seen by another person |
| Frame | left bar; keys: `F` |  | done in the browser, seen by another person |
| Task card | Insert; keys: `K` |  | done in the browser, seen by another person |
| Table | Insert |  | done in the browser, seen by another person |
| Document | Insert; keys: `D` |  | done in the browser, seen by another person |
| Question: a choice, words or a scale | Insert → Question, then its kind |  | e2e-ask.ts: a quiz is written in the window |
| Sticker | Insert |  | done in the browser, seen by another person |
| Element of a plugin | Insert | only when a plugin is installed on the server | done in the browser, seen by another person |
| Picture, GIF, PDF | Insert, or drop files on the board, or paste | not when the board has used up its space for files | done in the browser, seen by another person |
| Link card or film | Insert, or paste an address |  | done in the browser, seen by another person |
| Template | Insert; on an empty board also in the middle |  | done in the browser, seen by another person |
| Diagram or list from text | Insert |  | done in the browser, seen by another person |
| Paste elements, text, lists, tables, pictures | Board menu → Paste; keys: `Ctrl + V` |  | done in the browser, seen by another person |
| New branch or sibling of a diagram | keyboard only; keys: `Tab, Shift + Tab`; **phone: not there** |  | done in the browser, seen by another person |
| Put an element in the middle without a mouse | keyboard only; keys: `Enter with a tool chosen`; phone: not needed |  | e2e-access.ts: notes are placed, written and read out without a mouse |

## Changing

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Write in an element | yes | yes | – | – | yes | – | – | yes | – | yes |
| Fill in a task card or an element of a plugin | yes | yes | – | – | yes | – | – | yes | – | yes |
| Write in a table; add, remove and fit rows and columns | yes | yes | – | – | yes | – | – | yes | – | yes |
| Write in a document, also on a big screen | yes | yes | – | – | yes | – | – | yes | – | yes |
| Move | yes | yes | – | – | yes | – | – | yes | – | yes |
| Change the size, turn | yes | yes | – | – | yes | – | – | yes | – | yes |
| Bend a line, move its ends | yes | yes | – | – | yes | – | – | yes | – | yes |
| Colour | yes | yes | – | – | yes | – | – | yes | – | yes |
| Size and shape of notes, kind of a shape | yes | yes | – | – | yes | – | – | yes | – | yes |
| Look of lines and borders | yes | yes | – | – | yes | – | – | yes | – | yes |
| Look of text | yes | yes | – | – | yes | – | – | yes | – | yes |
| Align, sort, lay out | yes | yes | – | – | yes | – | – | yes | – | yes |
| Group and ungroup | yes | yes | – | – | yes | – | – | yes | – | – |
| Bring to front, send to back | yes | yes | – | – | yes | – | – | yes | – | – |
| Duplicate | yes | yes | – | – | yes | – | – | yes | – | – |
| Cut | yes | yes | – | – | yes | – | – | yes | – | – |
| Delete | yes | yes | – | – | yes | – | – | yes | – | yes |
| Undo and redo own changes | yes | yes | – | – | yes | – | – | yes | – | – |
| Give an element a link | yes | yes | – | – | yes | – | – | yes | – | yes |
| Size of a frame: 16:9, 4:3, A4, Phone | yes | yes | – | – | yes | – | – | yes | – | yes |
| Select or lock a frame with its contents | yes | yes | – | – | yes | – | – | yes | – | – |
| Stop and play a GIF | yes | yes | – | – | yes | – | – | yes | – | – |
| Turn the pages of a PDF for everybody | yes | yes | – | – | yes | – | – | yes | – | – |
| Lay out the pages of a PDF, make a note from its text | yes | yes | – | – | yes | – | – | yes | – | – |
| Buttons of an element from a plugin | yes | yes | – | – | yes | – | – | yes | – | – |
| Name of the board | yes | – | – | – | – | – | – | yes | – | – |
| Picture of the board in the list | yes | – | – | – | – | – | – | yes | – | – |
| Background: dots, grid or plain | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Write in an element | double click, or bar over the selection → Edit; keys: `Enter, or just type` | one person at a time; the element is free again a minute after the last key | done in the browser, seen by another person |
| Fill in a task card or an element of a plugin | double click |  | done in the browser, seen by another person |
| Write in a table; add, remove and fit rows and columns | double click on a cell; bar over the selection → Rows and columns; drag a border |  | done in the browser, seen by another person |
| Write in a document, also on a big screen | double click; bar over the selection → Write on a big screen; keys: `Ctrl + B, Ctrl + I, Tab` |  | done in the browser, seen by another person |
| Move | drag; Shift keeps the line, Ctrl switches the guides off; keys: `arrows, with Shift faster`; phone: select, then drag | not when locked or held by somebody else; with more than 20 people others see it when you let go | done in the browser, seen by another person |
| Change the size, turn | drag a corner, a side or the round handle |  | done in the browser, seen by another person |
| Bend a line, move its ends | drag a point of the line; double click takes it out |  | done in the browser, seen by another person |
| Colour | bar over the selection |  | done in the browser, seen by another person |
| Size and shape of notes, kind of a shape | bar over the selection |  | done in the browser, seen by another person |
| Look of lines and borders | bar over the selection |  | done in the browser, seen by another person |
| Look of text | bar over the selection |  | done in the browser, seen by another person |
| Align, sort, lay out | bar over the selection → Arrange; phone: only for a group, or for one element: several cannot be selected with a finger |  | done in the browser, seen by another person |
| Group and ungroup | bar over the selection; keys: `Ctrl + G, Ctrl + Shift + G`; phone: only ungroup: several cannot be selected with a finger |  | done in the browser, seen by another person |
| Bring to front, send to back | bar over the selection → More; keys: `], [` | not for a locked element | done in the browser, seen by another person |
| Duplicate | bar over the selection; keys: `Ctrl + D, Alt + drag` | a covered frame or table, with what lies on it, only by who leads: a copy made by somebody else would lie open | done in the browser, seen by another person |
| Cut | bar over the selection → More; keys: `Ctrl + X` |  | done in the browser, seen by another person |
| Delete | bar over the selection; keys: `Delete, Backspace` | not when locked or held by somebody else; asks first when comments would go too | done in the browser, seen by another person |
| Undo and redo own changes | arrows beside the name; keys: `Ctrl + Z, Ctrl + Shift + Z, Ctrl + Y`; phone: at the bottom | only since the board was opened; not votes, timer, plan or background | done in the browser, seen by another person |
| Give an element a link | bar over the selection → More |  | done in the browser, seen by another person |
| Size of a frame: 16:9, 4:3, A4, Phone | bar over the selection → More |  | done in the browser, seen by another person |
| Select or lock a frame with its contents | bar over the selection → More |  | done in the browser, seen by another person |
| Stop and play a GIF | bar over the selection |  | done in the browser, seen by another person |
| Turn the pages of a PDF for everybody | bar over the selection, or the bar under the PDF |  | done in the browser, seen by another person |
| Lay out the pages of a PDF, make a note from its text | the reading view |  | e2e-together.ts: reading view, note from a selection, pages laid out side by side (as the owner) |
| Buttons of an element from a plugin | bar over the selection |  | done in the browser, seen by another person |
| Name of the board | click the name, or Board menu |  | done in the browser, seen by another person |
| Picture of the board in the list | Board menu → Name and picture |  | e2e-pictures.ts: the name and the picture of a board are chosen in one window |
| Background: dots, grid or plain | Board menu |  | done in the browser, seen by another person |

## Locking and covering

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Lock and unlock | yes | yes | – | – | yes | – | – | yes | – | – |
| Lock so that only whoever manages the board unlocks | yes | – | – | – | – | – | – | yes | – | – |
| Cover and reveal an element or a frame | yes | – | – | – | – | – | – | yes | – | – |
| Look under covers for oneself | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Lock and unlock | bar over the selection | a locked element cannot be moved, changed or deleted by anybody until it is unlocked; agents leave it alone | done in the browser, seen by another person |
| Lock so that only whoever manages the board unlocks | bar over the selection → More | nobody else takes the lock off, also not with a message made by hand; somebody technical who may edit can still change or delete what is under it | done in the browser, seen by another person |
| Cover and reveal an element or a frame | bar over the selection | on screens and in downloads; the text is still in the browser of everybody, so it is not for secrets | done in the browser, seen by another person |
| Look under covers for oneself | Board menu | only when something is covered | done in the browser |

## Frames and presenting

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Show the frames one by one on the own screen | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Join the presentation of somebody who leads | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Laser pointer | yes | – | – | – | – | – | – | yes | – | – |
| Show the slides to everybody at once | yes | – | – | – | – | – | – | yes | – | – |
| Order, name, skip and lock frames | yes | yes | – | – | yes | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Show the frames one by one on the own screen | Present; keys: `arrows, Space, Enter, Page Up, Page Down, Esc`; phone: Board menu → Present; swipe | the board needs a frame; others are told only when the person leads the board | done in the browser, seen by another person |
| Join the presentation of somebody who leads | the invitation at the bottom | while somebody who leads the board presents; the slides of anybody else stay on their own screen | done in the browser, seen by another person |
| Laser pointer | while presenting; keys: `L` | others see the point, so it is for those who lead | done in the browser, seen by another person |
| Show the slides to everybody at once | while presenting → Lead |  | done in the browser, seen by another person |
| Order, name, skip and lock frames | Frames panel |  | done in the browser, seen by another person |

## Running a workshop

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Start, pause, change and stop the timer | yes | – | – | – | – | – | – | yes | – | yes, not as a draft |
| Mute the timer for oneself | yes | yes | yes | yes | yes | yes | yes | yes | demo | – |
| Bring everybody to the own place | yes | – | – | – | – | – | – | yes | – | – |
| Private writing: switch on, reveal | yes | – | – | – | – | – | – | yes | – | – |
| Write a question: its text, options, right answers, what 1 and 5 mean | yes | – | – | – | – | – | – | yes | – | – |
| Start a question | yes | – | – | – | – | – | – | yes | – | – |
| Show the result of a question, start it again | yes | – | – | – | – | – | – | yes | – | – |
| Answer a question, change the own answer | yes | yes | yes | – | yes | yes | – | yes | – | – |
| Start a vote | yes | – | – | – | – | – | – | yes | – | – |
| Vote, take a vote back | yes | yes | yes | – | yes | yes | – | yes | – | – |
| End the vote | yes | – | – | – | – | – | – | yes | – | – |
| See results of votes | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| Show results to everybody, hide them | yes | – | – | – | – | – | – | yes | – | – |
| Remove a finished vote | yes | – | – | – | – | – | – | yes | – | – |
| Picker wheel: names, spin | yes | – | – | – | – | – | – | yes | – | – |
| See the running step of the plan | yes | yes | yes | yes | yes | yes | yes | yes | demo | reads |
| Write the workshop plan | yes | – | – | – | – | – | – | yes | – | yes |
| Start the workshop, go to a step, finish | yes | – | – | – | – | – | – | yes | – | – |
| Let AI draft the plan, group notes, sum up | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Start, pause, change and stop the timer | timer in the top bar; phone: Workshop → Set a timer |  | done in the browser, seen by another person |
| Mute the timer for oneself | click the running time | while a timer runs | done in the browser |
| Bring everybody to the own place | Workshop, or the list of people |  | done in the browser, seen by another person |
| Private writing: switch on, reveal | Workshop → Private writing |  | done in the browser, seen by another person |
| Write a question: its text, options, right answers, what 1 and 5 mean | double click, or Edit on the bar; keys: `Enter` | while it is open only the text changes; after the result a change takes the result away, after asking; right answers are seen only by those who lead the board | e2e-ask.ts: a quiz is written in the window; changing the options after the result |
| Start a question | button on the card; phone: bar over the selection, like on a computer when the card is small on the screen | not a locked or covered one; a choice needs two options | e2e-ask.ts and server |
| Show the result of a question, start it again | button on the card; phone: bar over the selection, like on a computer when the card is small on the screen | whoever of those who lead, also when somebody else began it; starting again throws the answers away, after asking | e2e-ask.ts and server |
| Answer a question, change the own answer | on the card; Answer when the card is small on the screen, and for words; keys: `Tab, Enter`; phone: Answer in the notice at the bottom | while the question is open and not covered; one answer per person, up to three words; nobody sees who answered what | e2e-ask.ts and server |
| Start a vote | Voting and results; or More → Vote on the selected |  | done in the browser, seen by another person |
| Vote, take a vote back | click an element | while a vote runs; each person has a number of votes. Not on what is covered or lies under a cover, and only on what the vote is about; the server asks the same | done in the browser, seen by another person |
| End the vote | bar of the vote | whoever of those who lead, also when somebody else began it | done in the browser, seen by another person |
| See results of votes | Voting and results | when the vote has ended | done in the browser, seen by another person |
| Show results to everybody, hide them | Voting and results |  | done in the browser, seen by another person |
| Remove a finished vote | Voting and results |  | done in the browser, seen by another person |
| Picker wheel: names, spin | Workshop → Picker wheel |  | done in the browser, seen by another person |
| See the running step of the plan | strip at the top | while a workshop runs | done in the browser, seen by another person |
| Write the workshop plan | Workshop → Workshop plan |  | done in the browser, seen by another person |
| Start the workshop, go to a step, finish | Workshop plan | whoever of those who lead, also when somebody else began it | done in the browser, seen by another person |
| Let AI draft the plan, group notes, sum up | Workshop plan |  | e2e-together.ts: the assistant is one click away before the workshop, at a grouping step and after it, and only for people with an account |

## AI and agents

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Write to the built-in assistant | yes | yes | yes | yes | – | – | – | with an own key | – | – |
| Connect the program of an agent that is on the same computer | yes | yes | yes | yes | – | – | – | yes | – | – |
| Invite an own agent and talk with it | yes | yes | yes | yes | – | – | – | yes | – | – |
| Add a standing agent | yes | yes | – | – | – | – | – | with an own key | – | – |
| Remove a standing agent | yes | began | – | – | began | – | – | yes | – | – |
| Ask a standing agent in a comment | yes | yes | yes | – | yes | yes | – | yes | – | – |
| Accept and reject what an agent proposes | yes | yes | – | – | – | – | – | yes | – | – |
| Undo what an agent did | yes | yes | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Write to the built-in assistant | AI; keys: `/` | on a board of somebody else only if its owner allows others their own AI; needs a key or a shared model; for people who look or comment it only answers. server staff looking at the demo: what visitors of the demo wrote goes to no AI. demo account: only with a key of their own | on the server |
| Connect the program of an agent that is on the same computer | AI → Invite an agent | only in the program for one computer; an agent connects only from that computer, never over the local network or a tunnel | host.ts: agents, tokens and the API answer only on this computer, and keep working there while the tunnel is on; e2e-desk.ts: a program asks for access, the owner answers in the window, the agent works while the tunnel is on |
| Invite an own agent and talk with it | AI → Invite an agent | on a board of somebody else only if its owner allows others their own AI; the agent can do what its person can; one agent per person at a time | talk.ts: invitation, talk, stop, end (as the owner); who may: who-can.ts |
| Add a standing agent | AI → Standing agents | demo account: only with a key of their own | on the server |
| Remove a standing agent | AI → Standing agents |  | on the server |
| Ask a standing agent in a comment | a comment with its name, like @scribe | it only proposes changes | on the server |
| Accept and reject what an agent proposes | bar at the bottom, or AI changes; phone: the same; the list of all is in AI changes | a guest who co-hosts may too | done in the browser, seen by another person |
| Undo what an agent did | AI changes; under its answer; phone: the same; a guest who co-hosts: Board menu → AI changes | a guest who co-hosts may too | done in the browser, seen by another person |

## Versions

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Save a version, see the saved ones | yes | yes | – | – | – | – | – | yes | – | – |
| Go back to a saved version | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Save a version, see the saved ones | Board menu → Version history | a guest who co-hosts may too | done in the browser, seen by another person |
| Go back to a saved version | Board menu → Version history | what is on the board is saved first; it changes the board for everybody, so it is for those who lead | done in the browser, seen by another person |

## People and access

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| See who has access | yes | yes | – | – | – | – | – | yes | – | – |
| Links for guests: switch on and off, copy | yes | – | – | – | – | – | – | yes | – | – |
| Give, change and take access of people with an account | yes | – | – | – | – | – | – | – | – | – |
| Password for the links: set, change, take off | yes | – | – | – | – | – | – | yes | – | – |
| Waiting room: switch on, let in, refuse | yes | – | – | – | – | – | – | yes | – | – |
| Make a person a co-host, or take that away | yes | – | – | – | – | – | – | yes | – | – |
| Remove a person, take the block off | yes | – | – | – | – | – | – | yes | – | – |
| Let others use their own AI on the board | yes | – | – | – | – | – | – | yes | – | – |
| Hand the board over | yes | – | – | – | – | – | – | – | – | – |
| What people of the space may do | yes | – | – | – | – | – | – | yes | – | – |
| Let guests reach a board on this computer | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| See who has access | Share | on a private board people with an account who edit also see the e-mail addresses; a guest who co-hosts sees only names | done in the browser |
| Links for guests: switch on and off, copy | Share | switching a link off puts out everybody who came with it | done in the browser, seen by another person |
| Give, change and take access of people with an account | Share | demo account: shares only with a link | done in the browser, seen by another person |
| Password for the links: set, change, take off | Share | only new people are asked for it; whoever was on the board before comes back without it | done in the browser, seen by another person |
| Waiting room: switch on, let in, refuse | Share; the queue appears on the right |  | done in the browser, seen by another person |
| Make a person a co-host, or take that away | crown in the list of people, or Share | the person has been let onto the board; a co-host cannot be removed before this is taken away | e2e-cohost.ts: a co-host runs the board, and loses it when it is taken away |
| Remove a person, take the block off | list of people, or Share | the person leaves at once; the waiting room is switched on | done in the browser, seen by another person |
| Let others use their own AI on the board | Share | off on every board until whoever owns or manages it switches it on, not a co-host; what is on the board then goes to the AI companies the others chose | who-can.ts: nothing that acts for somebody else reaches a board until its owner allows it |
| Hand the board over | Share | demo account: shares only with a link. board of a space: a board of a space has no person as its owner | e2e-access.ts: a board can be handed over |
| What people of the space may do | Share | only a board that lies in a space | e2e-spaces.ts: the owner chooses what people of the space may do; who may: who-can.ts |
| Let guests reach a board on this computer | Share, or the button at the top of the list of boards | only in the program for one computer, and only on that computer; off at the start, unless the owner chose to connect with the program | host.ts: the tunnel from start to end, and what its guests can reach; local.ts: sharing is off at the start and only the owner can change it |

## The board as a whole

### Who

| Function | Leads | Edits | Comments | Looks | Guest edits | Guest comments | Guest looks | Demo | Staff | Agent |
|---|---|---|---|---|---|---|---|---|---|---|
| Make an own copy | yes | yes | yes | yes | – | – | – | yes | – | – |
| Leave a shared board | yes | yes | yes | yes | – | – | – | yes | – | – |
| Move the board to a space, take it out | yes | – | – | – | – | – | – | yes | – | – |
| Put the board in the trash, bring it back | yes | – | – | – | – | – | – | yes | – | – |

### When and how

| Function | How | When, and what to know | Checked |
|---|---|---|---|
| Make an own copy | list of boards | people who only look or comment get a copy without what is covered. server staff looking at the demo: boards of the demo are only looked at | on the server |
| Leave a shared board | list of boards |  | on the server |
| Move the board to a space, take it out | list of boards | out of a space only its lead | e2e-spaces.ts, spaces.ts |
| Put the board in the trash, bring it back | list of boards | everybody on the board leaves it at once | on the server |

## What changes the rules

| When | What happens |
|---|---|
| A vote is on | Everybody who may comment has the plus and the minus. How others vote is secret until the end. Whoever leads the board ends it |
| Private writing is on | A new note is seen only by its author, also not by the owner of the board. It is hidden on the screen, in downloads and from agents of others. It cannot be copied either. The text is still in the browser of everybody |
| Somebody who leads presents | Others get an invitation to join. "Lead" shows the slides to everybody at once. The slides of anybody else stay on their own screen |
| A workshop runs by a plan | Whoever leads the board goes to the next step |
| The person who began it has left | Nothing changes: the owner and the other co-hosts end a vote, a question, private writing and the plan. A timer ends by itself |
| Co-hosting is taken away | The buttons for leading go away at once, without a reload. Slides shown to others end. A timer, a vote or a question the person began stays, and whoever leads ends it |
| An element is locked | Nobody moves, changes or deletes it before it is unlocked. Everybody who edits may unlock it. Comments, votes and reactions still work. Agents leave it alone |
| An element is locked by the owner | Only whoever leads the board unlocks it. The server keeps the lock on |
| A frame is locked | The frame stays. What lies on it still moves. It can be covered, and its place in the order can change |
| An element is covered | Others see a cover with an eye. Whoever leads the board can look under it, and reveals it |
| Somebody writes in an element or moves it | Others see the name of that person on it and cannot change it, agents too. It is free a minute after the last key |
| No network | Writing on the board goes on and is sent when the network is back. Comments, votes, hands, versions and sharing say "No connection to the server." |
| More than 20 people | Others see who changes what, and the result, but not the movement on its way |
| More than 50 people | Cursors are not shown, only the one of the person who presents or leads. Two people can then take the same element at once |
| The board is full | The last change is not saved, the board opens again and says why |
| The waiting room is on | A new guest waits until somebody who manages the board lets them in. Whoever was here before comes back without asking |
| Somebody was removed | They lose access at once, and in the same browser no link lets them back until the block is taken off. From another browser they could give another name, so the waiting room is switched on |
| A link is switched off | Everybody who came with it leaves at once. Switched on again, it is a new link |

## Agents

An agent never has more rights than its person. If the person only looks, the agent only reads. An agent has a level too: it reads, it proposes (people accept or reject) or it writes at once.

| Agent | Whose rights | Level | Where |
|---|---|---|---|
| Own agent with a token | the person who made the token | chosen with the token: reads, proposes or writes | all boards of the person, or the one board chosen with the token |
| Own agent invited in the AI panel | the person who invited it | chosen with the invitation | this board only, for one day |
| Standing agent | the person who added it | reads and proposes, never writes at once | this board, when somebody calls it in a comment. Everybody who comments can call it, so it is not shown covered things, does not lead the meeting (no plan, timer, question or cover), and writes only its answer in the thread it was called in |
| Built-in assistant | the person who writes to it | "Drafts first" proposes, "Changes at once" writes; for people who look or comment it only reads | this board, while the person writes to it |

Agents never get the switches for access: links, people, waiting room, deleting the board. They do not start votes, vote, react, lock or present. The timer, the plan and questions are for agents of people who lead the board; the agent of a co-host is not one of them.

| Tool | What it does | The person has to | Level | Own agent | Standing agent and assistant |
|---|---|---|---|---|---|
| `list_boards` | List the boards of the person | anybody with an account | reads | yes | – |
| `create_board` | Create a board | anybody with an account | writes | yes | – |
| `list_templates` | List templates | anybody with an account | reads | yes | yes |
| `list_custom_elements` | List elements of plugins | anybody with an account | reads | yes | yes |
| `search` | Search all boards of the person | anybody with an account | reads | yes | – |
| `get_board` | Read the board | look | reads | yes | yes |
| `view_board` | Look at a picture of the board | look | reads | yes | yes |
| `get_change` | Ask what became of a change | look | reads | yes | – |
| `list_requests` | List comments with @agent | look | reads | yes | – |
| `read_document` | Read a PDF | look | reads | yes | yes |
| `get_plan` | Read the workshop plan | look | reads | yes | yes |
| `get_votes` | Read the results of a vote | look | reads | yes | yes |
| `wait_for_message` | Sit on the board and talk with the person | look | reads | yes | – |
| `add_elements` | Add elements | edit | proposes or writes | yes | yes |
| `add_diagram` | Draw a diagram | edit | proposes or writes | yes | yes |
| `add_template` | Add a template | edit | proposes or writes | yes | yes |
| `update_elements` | Change elements | edit | proposes or writes | yes | yes |
| `organize` | Group and arrange elements | edit | proposes or writes | yes | yes |
| `delete_elements` | Delete elements | edit | proposes or writes | yes | yes |
| `set_plan` | Write the workshop plan | lead | proposes or writes | yes | the assistant |
| `comment` | Write a comment | comment | proposes or writes | yes | the assistant |
| `timer` | Start and stop the timer | lead | writes | yes | the assistant, with "Changes at once" |
| `run_question` | Start a question, show its result, start it again | lead | writes | yes | the assistant, with "Changes at once" |

## Programs: the HTTP API

The same tokens and the same rules as for agents. The address starts with `/api/v1`. See [API.md](API.md).

| Address | What it does | The person has to | Level of the token |
|---|---|---|---|
| `GET /` | About the API | nothing, it is public | no token |
| `GET /openapi.json` | Description for machines | nothing, it is public | no token |
| `GET /me` | Whose token it is | anybody with an account | reads |
| `GET /boards` | List of boards | anybody with an account | reads |
| `GET /spaces` | List of spaces | anybody with an account | reads |
| `POST /boards` | Create a board | anybody with an account | writes |
| `GET /custom-elements` | Elements of plugins | anybody with an account | reads |
| `GET /tools` | List of tools | anybody with an account | reads |
| `POST /tools/:name` | Use a tool | look | reads |
| `GET /agent` | The invitation, read by the agent | anybody with an account | reads |
| `GET /boards/:id` | Read a board | look | reads |
| `GET /boards/:id/elements` | Read the elements | look | reads |
| `GET /boards/:id/elements/:el` | Read one element | look | reads |
| `GET /boards/:id/changes` | What changed | look | reads |
| `POST /boards/:id/elements` | Add elements | edit | proposes or writes |
| `PATCH /boards/:id/elements` | Change elements | edit | proposes or writes |
| `PATCH /boards/:id/elements/:el` | Change one element | edit | proposes or writes |
| `DELETE /boards/:id/elements/:el` | Delete one element | edit | proposes or writes |
| `DELETE /boards/:id/elements` | Delete elements | edit | proposes or writes |
| `PUT /boards/:id/sync` | Keep in step with another tool | edit | writes |

## The server behind the buttons

What the server checks by itself, whatever the browser says. "began" and "own" are checked here too.

| Address | What it does | Least right | Account | Exceptions |
|---|---|---|---|---|
| `GET …` | Open the board | look |  |  |
| `GET …/thumb` | Picture of the board in the list | look |  |  |
| `GET …/export/:fmt` | Download as Markdown, JSON, SVG or PNG | look |  |  |
| `GET /f/:id/:file` | See a picture or a PDF that lies on the board | look |  |  |
| `PATCH …` | Change the name and the picture of the board | lead |  |  |
| `GET …/face` | See the picture for the list before it is saved | lead |  |  |
| `DELETE …` | Put the board in the trash | lead |  | co-host: only the owner; co-host without an account: only the owner |
| `POST …/untrash` | Bring the board back from the trash | lead |  | co-host: only the owner; co-host without an account: only the owner |
| `POST …/copy` | Make an own copy of the board | look | needed | server staff at the demo: boards of the demo are only looked at |
| `POST …/leave` | Leave a board that was shared with you | look | needed |  |
| `GET …/share` | See who has access | edit |  |  |
| `POST …/links` | Switch a link for guests on or off | lead |  |  |
| `POST …/members` | Give a person with an account access | lead |  | demo account: a demo account shares only with a link; co-host without an account: needs an account |
| `DELETE …/members/:uid` | Take access from a person with an account | lead |  |  |
| `POST …/owner` | Hand the board over to another person | lead |  | co-host: only the owner; co-host without an account: only the owner; demo account: a demo account shares only with a link; lead of a space: a board of a space has no person as its owner; manager: a board of a space has no person as its owner |
| `POST …/space` | Say what people of the space may do on the board | lead |  | co-host: only the owner; co-host without an account: only the owner; owner: only for a board that lies in a space; demo account: only for a board that lies in a space |
| `POST …/own-ai` | Let others use their own AI on the board | lead |  | co-host: only the owner; co-host without an account: only the owner |
| `POST …/out` | Show a person out | lead |  |  |
| `POST …/host` | Make a person a co-host, or take that away | lead |  |  |
| `POST …/back` | Take the block off | lead |  |  |
| `POST …/admit` | Let somebody in from the waiting room | lead |  |  |
| `POST …/door` | Switch the waiting room on or off | lead |  |  |
| `POST …/pass` | Set or take off the password for the links | lead |  |  |
| `GET …/door` | Ask whether one may come in | look |  |  |
| `POST …/peek` | Read the name of the board before coming in with a link | look |  |  |
| `POST …/enter` | Come in with a link | look |  | person who was removed: shown out |
| `POST …/files` | Add a picture, a GIF or a PDF | edit |  |  |
| `POST …/link` | Ask for the title and the picture of a page | edit |  |  |
| `POST …/files/:file/page/:n` | Leave a picture of a page of a PDF (also who added the file, for an hour) | lead |  |  |
| `POST …/files/:file/small` | Leave a small copy of a picture (also who added the file, for an hour) | lead |  |  |
| `POST …/files/:file/text` | Leave the text of a PDF for agents (also who added the file, for an hour) | lead |  |  |
| `POST …/files/copy` | Bring a picture along from another board | edit |  |  |
| `POST …/comments` | Write a comment, answer, close and open a thread | comment |  |  |
| `PATCH …/comments/:tid` | Move a comment of somebody else | edit |  |  |
| `PATCH …/comments/:tid (own)` | Move an own comment | comment |  |  |
| `DELETE …/comments/:tid` | Delete a thread that somebody else began | lead |  |  |
| `DELETE …/comments/:tid (own)` | Delete an own thread | comment |  |  |
| `PATCH …/comments/:tid/:mid` | Change what somebody else wrote | lead |  | co-host: nobody changes the words of others; co-host without an account: nobody changes the words of others; owner: nobody changes the words of others; demo account: nobody changes the words of others; lead of a space: nobody changes the words of others; manager: nobody changes the words of others |
| `PATCH …/comments/:tid/:mid (own)` | Change an own comment | comment |  |  |
| `DELETE …/comments/:tid/:mid` | Delete one comment of somebody else | lead |  |  |
| `DELETE …/comments/:tid/:mid (own)` | Delete one own comment | comment |  |  |
| `POST …/vote/start` | Start a vote | lead |  |  |
| `GET …/vote` | See the own votes | look |  |  |
| `POST …/vote` | Vote | comment |  |  |
| `POST …/vote/stop` | End a vote | lead |  |  |
| `POST …/vote/stop (its host has gone)` | End a vote when whoever began it has gone: still only who leads | lead |  |  |
| `GET …/ask` | See the own answers to open questions | look |  |  |
| `GET …/ask/:el/right` | See the right options one marked in a question | lead |  |  |
| `POST …/ask/:el/right` | Mark the right options of a question | lead |  |  |
| `POST …/ask/marks` | Carry the right options over to a copy of a question | lead |  |  |
| `POST …/ask/:el/start` | Start a question | lead |  |  |
| `POST …/ask/:el/answer` | Answer a question | comment |  |  |
| `POST …/ask/:el/show` | Show the result of a question | lead |  |  |
| `POST …/ask/:el/show (its host has gone)` | Show the result of a question when whoever began it has gone: still only who leads | lead |  |  |
| `POST …/ask/:el/again` | Start a question again | lead |  |  |
| `POST …/ask/:el/again (its host has gone)` | Start a question again when whoever began it has gone: still only who leads | lead |  |  |
| `POST …/react` | React to a note with an emoji | comment |  |  |
| `POST …/hand` | Raise the own hand | look |  |  |
| `POST …/hand (of others)` | Lower the hands of others | lead |  |  |
| `GET …/history` | See the saved versions | edit |  |  |
| `POST …/history` | Save a version with a name | edit |  |  |
| `POST …/history/:sid` | Go back to a saved version | lead |  |  |
| `POST …/ai` | Write to the built-in assistant | look | needed | server staff at the demo: what visitors of the demo wrote goes to no AI model; demo account: needs a key of their own |
| `GET …/agents` | See the standing agents of the board | look |  |  |
| `POST …/agents` | Add a standing agent | edit | needed, came without a link | demo account: needs a key of their own |
| `DELETE …/agents/:agent` | Remove a standing agent of somebody else | lead |  | co-host without an account: needs an account |
| `GET …/talk` | Read the own talk with an agent | look | needed, came without a link |  |
| `POST …/talk` | Write to the own agent | look | needed, came without a link |  |
| `DELETE …/talk` | Clear the own talk | look | needed, came without a link |  |
| `POST …/talk/stop` | Stop the own agent | look | needed, came without a link |  |
| `POST …/talk/end` | End the session with the own agent | look | needed, came without a link |  |
| `POST …/talk/invite` | Invite an own agent | look | needed, came without a link |  |

Everything else on the board goes straight between the browsers, through one connection. The server lets changes of the content through for people who edit and drops them for others. It does not look inside the content. What leads the meeting it lets through only from whoever leads the board, and undoes it otherwise, before anybody else sees it: the settings below, a new question and what a question asks, covering and revealing, a new covered frame or table, any change to one that is there (besides its place in the order of slides) or to what lies on it, the lock of the owner and what is under it, and in what a browser says about its person: showing slides to others, taking everybody along, calling everybody and the pointer.

Three things no browser writes straight into the board, whoever sits at it: comments, reactions, and changes of agents. Comments and reactions carry a name, so they go through the server, which knows who is signed in. A change of an agent is made by the server; a browser can accept or reject one that waits, take back one that was applied, and clear old ones away, and what it leaves for "Undo" has to be the reverse of the change and nothing else. A change that covers, reveals, locks for the owner or touches a question is accepted and taken back by whoever leads. What was deleted comes back, on "Undo", with the cover, the lock and the reactions it had.

| Setting of the board | Who changes it, kept by the server |
|---|---|
| name of the board | who leads |
| background | who leads |
| picture in the list | who leads |
| the vote that runs | through the server |
| finished votes | who leads |
| results shown to everybody | who leads |
| raised hands | through the server |
| timer | who leads |
| private writing | who leads |
| workshop plan | who leads |
| picker wheel | who leads |

## What to be honest about

- The browser of everybody on the board, also of a guest who only looks, gets the whole board. Somebody who knows how can read covered elements and private writing there. Do not put secrets under a cover.
- Somebody who knows how and may edit cannot change, move or delete what the owner locked, nor start or end a timer, a vote, a question, private writing or the plan.
- The same person cannot cover, reveal, move, resize or delete a covered frame or table. What lies on it is as if locked for them until it is revealed.
- A person who edits a private board sees the e-mail addresses of the people it is shared with. Guests who came with a link see only names.

## Known faults

None. What the tests have found is repaired, and `tests/e2e-who-can.ts` checks that it stays so.
