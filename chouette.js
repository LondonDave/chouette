import { DurableObject } from "cloudflare:workers";

// Names on the login page. Each opens a WebSocket at /<name>.
const PLAYERS = ['Andy', 'Chris', 'Dave', 'Nick'];

// Worker
export default {
    async fetch(request, env, ctx) {
        const path = new URL(request.url).pathname.toLowerCase();
        // All requests go to the same Durable Object instance, so everyone shares one chouette.
        const stub = env.CHOUETTE.get(env.CHOUETTE.idFromName("chouette"));

        if (path === "/newgame") return stub.fetch(request);

        if (PLAYERS.some(p => path === "/" + p.toLowerCase())) {
            if (request.headers.get("Upgrade") !== "websocket") {
                return new Response("Worker expected Upgrade: websocket", { status: 426 });
            }
            if (request.method !== "GET") {
                return new Response("Worker expected GET method", { status: 400 });
            }
            return stub.fetch(request);
        }

        // Everything else is served from ./public by the assets binding; this is only reached for unknown paths.
        return new Response("Not found", { status: 404 });
    },
};

// ---- game logic (from the Node version) ----
// Boards are seen from the player to move: positive = their checkers, index 25 = their bar, 0 = off.

function bearingOff(board) {
    for (let i = 25; i > 6; i--) {
        if (board[i] > 0) return false;
    }
    return true;
}

function applyMoves(board, partmove) {
    const newboard = Object.assign([], board);
    partmove.forEach(move => {
        newboard[move[0]]--;
        if (move[1] != 0)
            if (newboard[move[1]] == -1) {
                newboard[move[1]] = 1;
                newboard[0]--;
            }
            else {
                newboard[move[1]]++;
            }
    })
    return newboard;
}

function possibleMoveItem(board, die) {
    const move = [];

    if (board[25] > 0) {
        if (board[25 - die] >= -1) move.push([25, 25 - die])
    }
    else if (bearingOff(board)) {
        let canBearOffSmaller = true;
        if (board[die] > 0) {
            move.push([die, 0]);
            canBearOffSmaller = false;
        }
        for (let i = die + 1; i <= 6; i++) {
            if (board[i] > 0) canBearOffSmaller = false;
            if (board[i] > 0 && board[i - die] >= -1) move.push([i, i - die]);
        }
        if (canBearOffSmaller) {
            for (let i = die - 1; i > 0; i--) {
                if (board[i] >= 1) {
                    move.push([i, 0]);
                    break;
                }
            }
        }
    }
    else {
        for (let i = 24; i > 0; i--) {
            if (i - die > 0) {
                if (board[i] > 0 && board[i - die] >= -1) move.push([i, i - die]);
            }
        }
    }
    return move;
}

function addPossibleMoves(board, partmoves, die) {
    const newMoves = [];
    if (partmoves.length == 0) {
        possibleMoveItem(board, die).forEach(item => {
            newMoves.push([item])
        })
    }
    else {
        partmoves.forEach(partmove => {
            newMoves.push(JSON.parse(JSON.stringify(partmove)))

            const newboard = applyMoves(board, partmove);
            possibleMoveItem(newboard, die).forEach(item => {
                const partmovecopy = JSON.parse(JSON.stringify(partmove))
                partmovecopy.push(item)
                newMoves.push(partmovecopy)
            })
        })
    }
    return newMoves;
}

function canOpponentMove(game) {
    let board = JSON.parse(JSON.stringify(game.board));
    if (game.turn == "captain") {
        board = board.reverse().map(x => -x);
    }

    let canmove = false;
    for (let die = 1; die <= 6; die++) {
        if (possibleMoveItem(board, die).length > 0) canmove = true;
    }
    return canmove;
}

function possibleMoves(game) {
    let board = JSON.parse(JSON.stringify(game.board));
    if (game.turn == "box") {
        board = board.reverse().map(x => -x);
    }

    if (game.dice[0] != game.dice[1]) {
        const h = addPossibleMoves(board, [], game.dice[0]);
        let highfirst = addPossibleMoves(board, h, game.dice[1])
        const maxhighmoves = highfirst.map(x => x.length).reduce((m, x) => Math.max(m, x), 0);
        highfirst = highfirst.filter(x => x.length == maxhighmoves);

        const l = addPossibleMoves(board, [], game.dice[1]);
        let lowfirst = addPossibleMoves(board, l, game.dice[0])
        const maxlowmoves = lowfirst.map(x => x.length).reduce((m, x) => Math.max(m, x), 0);
        lowfirst = lowfirst.filter(x => x.length == maxlowmoves);

        if (maxhighmoves == 2 && maxlowmoves == 2) {
            return highfirst.concat(lowfirst).map(x => JSON.stringify(x))
        }
        else if (maxhighmoves == 1 && maxlowmoves == 1) {
            return highfirst.map(x => JSON.stringify(x))
        }
        else if (maxhighmoves > maxlowmoves) {
            return highfirst.map(x => JSON.stringify(x))
        }
        else if (maxlowmoves > maxhighmoves) {
            return lowfirst.map(x => JSON.stringify(x))
        }
        else return []
    }
    else {
        const first = addPossibleMoves(board, [], game.dice[0]);
        const second = addPossibleMoves(board, first, game.dice[0]);
        const third = addPossibleMoves(board, second, game.dice[0]);
        const fourth = addPossibleMoves(board, third, game.dice[0]);

        const maxmoves = fourth.map(x => x.length).reduce((m, x) => Math.max(m, x), 0);
        return fourth.filter(x => x.length == maxmoves).map(x => JSON.stringify(x));
    }
}

function checkValid(moves, clicks, pos, move) {
    const partialMove = JSON.stringify(clicks.map(([a, b, c]) => [a, b]).concat([[pos, Math.max(pos - move, 0)]]));

    let valid = false;
    moves.forEach((validMove) => {
        if (validMove.startsWith(partialMove.substring(0, partialMove.length - 1))) valid = true;
    })
    return valid;
}

function checkComplete(moves, clicks) {
    if (moves.length === 0 && clicks.length === 0) return true;

    const partialMove = JSON.stringify(clicks.map(([a, b, c]) => [a, b]));

    let complete = false;
    moves.forEach((validMove) => {
        if (validMove == partialMove) complete = true;
    })
    return complete;
}

function getRandomInt(max) {
    return Math.floor(Math.random() * max);
}

function compare(a, b) {
    if (a > b) return -1;
    if (a < b) return 1;
    return 0;
}

const copy = x => JSON.parse(JSON.stringify(x));

// board: [0,-1,-1,-1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,0],
const initgame = { board: [0, -2, 0, 0, 0, 0, 5, 0, 3, 0, 0, 0, -5, 5, 0, 0, 0, -3, 0, -5, 0, 0, 0, 0, 2, 0], turn: "", dice: null, lowDiceFirst: 0, clicks: [] }
//const initgame = {"board":[0,0,0,1,2,0,3,0,3,3,0,0,0,0,0,0,0,0,2,-3,-2,-3,-3,-2,-2,1],"turn":"box","dice":null,"lowDiceFirst":0,"clicks":[]}

// ---- Durable Object: holds the one shared chouette and every player's WebSocket ----
//
// Chouette state (see my_chouette_rules.md):
//   known      names in order of first connection; fixes each player's colour (score keys follow this order)
//   rotation   [box, captain, ...team]
//   captain    the real Captain at the start of this game (rules 16/17: only they go to the bottom on a drop)
//   cubes      per team member {level, owner, status, by}: level 1 is shown as 64; owner 0 middle, 1 player, -1 box;
//              status '' | 'offered' | 'taken' | 'dropped'; by = 'box' | 'team' while offered
//   score      {name: [points per game]}, every list the same length; rowOpen = this game's row exists
export class ChouetteServer extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        // Rebuild the session map from sockets the runtime kept open while this object hibernated.
        this.sessions = new Map();
        for (const ws of this.ctx.getWebSockets()) {
            const info = ws.deserializeAttachment();
            if (info) this.sessions.set(ws, { name: info.name });
        }

        // startgame: the position at the start of the current turn (what reset goes back to)
        // currentgame: startgame plus the moves clicked so far this turn
        const saved = this.ctx.storage.kv.get("state") || {};
        this.known = saved.known || [];
        this.rotation = saved.rotation || [];
        this.score = saved.score || {};
        this.rowOpen = saved.rowOpen || false;
        if (saved.currentgame && saved.cubes) {
            this.startgame = saved.startgame;
            this.currentgame = saved.currentgame;
            this.validmoves = saved.validmoves;
            this.cubes = saved.cubes;
            this.captain = saved.captain;
            this.captainBeatBox = saved.captainBeatBox || false;
        }
        else this.startGame();
        // players connected while this object was asleep (or saved by older code) join now
        this.sessions.forEach(info => this.join(info.name));
    }

    save() {
        this.ctx.storage.kv.put("state", {
            startgame: this.startgame, currentgame: this.currentgame, validmoves: this.validmoves,
            known: this.known, rotation: this.rotation, captain: this.captain, cubes: this.cubes,
            score: this.score, rowOpen: this.rowOpen,
            captainBeatBox: this.captainBeatBox,
        });
    }

    // ---- players, rotation and score sheet ----

    rows() {
        return Math.max(0, ...Object.values(this.score).map(l => l.length));
    }

    // First connection: keep the colour order and a score column; new players go to the end of the rotation
    // (rule 14). Once the opening roll has been made they wait for the next game: no cube until startGame.
    join(name) {
        if (!name) return;
        if (!this.known.includes(name)) this.known.push(name);
        if (!this.score[name]) this.score[name] = new Array(this.rows()).fill(0);
        this.orderScore();
        if (!this.rotation.includes(name)) this.rotation.push(name);
        const started = this.currentgame && this.currentgame.turn != '';
        if (this.rotation.indexOf(name) > 0 && !this.cubes[name] && !started) this.cubes[name] = { level: 1, owner: 0, status: '' };
        if (!this.captain && this.rotation.length > 1) this.captain = this.rotation[1];
    }

    // score keys in first-connection order, so each player keeps their colour
    orderScore() {
        const s = {};
        this.known.forEach(p => { if (this.score[p]) s[p] = this.score[p]; });
        this.score = s;
    }

    connectedNames() {
        return [...new Set([...this.sessions.values()].map(s => s.name))];
    }

    box() {
        return this.rotation[0];
    }

    // a team member whose cube is still in this game
    active(name) {
        return this.rotation.indexOf(name) > 0 && this.cubes[name] && this.cubes[name].status != 'dropped';
    }

    // plays the board for the team: the Captain, or the Acting Captain after drops
    boardPlayer() {
        return this.rotation.slice(1).find(p => this.active(p)) || null;
    }

    roleOf(name) {
        if (name == this.box()) return 'box';
        if (name == this.boardPlayer()) return 'captain';
        return 'crew';
    }

    // points for a player in this game's row; the Box gets the opposite, so every row adds up to 0
    pay(name, points) {
        if (!this.rowOpen) {
            Object.values(this.score).forEach(l => l.push(0));
            this.rowOpen = true;
        }
        const add = (p, n) => { const l = this.score[p]; l[l.length - 1] += n; };
        add(name, points);
        add(this.box(), -points);
    }

    // /newgame: a new session. Shuffle the connected players into the rotation and clear the scores (rule 12).
    newSession() {
        const players = this.connectedNames();
        for (let i = players.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [players[i], players[j]] = [players[j], players[i]];
        }
        this.rotation = players;
        this.score = {};
        this.known.forEach(p => { this.score[p] = []; });
        this.rowOpen = false;
        this.startGame();
    }

    // A fresh board: cubes in the middle on 64 (rule 3), rotation[1] is Captain (rule 13)
    startGame() {
        this.startgame = copy(initgame);
        this.currentgame = copy(initgame);
        this.validmoves = [];
        this.cubes = {};
        this.rotation.slice(1).forEach(p => { this.cubes[p] = { level: 1, owner: 0, status: '' }; });
        this.captain = this.rotation[1] || null;
        this.captainBeatBox = false;   // set when the Box drops the Captain's double
        this.rowOpen = false;
    }

    // End of a game: the result of Box v Captain decides the rotation (rule 15), then the next game starts.
    // Only the Box or the Captain ever go to the bottom. Acting Captains keep their place whether they
    // win, lose or drop, so after the Captain drops (and goes to the bottom, rule 16) the first Acting Captain
    // is at rotation[1] and is Captain next game.
    //   Box dropped the Captain's double: the Captain has beaten the Box -> Captain becomes Box, Box to bottom
    //   Captain dropped: already at the bottom, the Box stays -> no further change
    //   Captain played to the end: Captain wins -> Captain becomes Box, Box to bottom; Box wins -> Captain to bottom
    // winner 'team' or 'box'; board = who was playing the board for the team (null if everyone dropped)
    finishGame(winner, board) {
        const box = this.box(), cap = this.captain;
        if (!this.rowOpen) this.pay(box, 0);   // every game gets a row, even with no points
        if (this.captainBeatBox || (board && board == cap && winner == 'team')) {
            this.rotation = [cap, ...this.rotation.filter(p => p != cap && p != box), box];
        }
        else if (board && board == cap && winner == 'box') {
            this.rotation = [box, ...this.rotation.filter(p => p != cap && p != box), cap];
        }
        this.startGame();
    }

    // ---- the doubling cube ----
    // One message for every cube click: left = double or take, right = drop.
    cube(clicker, player, drop) {
        const c = this.cubes[player];
        if (!c || !this.active(player)) return;
        const game = this.currentgame;

        if (c.status == 'offered') {
            // the Box answers a team member's double; a team member answers the Box's double (rule 8)
            const responder = c.by == 'box' ? player : this.box();
            if (clicker != responder) return;
            if (!drop) {
                c.level *= 2;
                c.owner = c.by == 'box' ? 1 : -1;
                c.status = 'taken';
                delete c.by;
            }
            else this.dropCube(player, c.by);
            return;
        }

        if (drop) return;
        // doubles only after a pickup and before the roll, never before the first roll (rules 4 and 9)
        if (game.turn == '' || game.dice != null) return;
        if (game.turn == 'box' && clicker == this.box() && (c.owner == 0 || c.owner == -1)) {
            c.status = 'offered'; c.by = 'box';          // rule 6/7: the Box, when the cube is central or its own
        }
        else if (game.turn == 'captain' && clicker == player && (c.owner == 0 || c.owner == 1)) {
            c.status = 'offered'; c.by = 'team';         // rule 6/7: the player, when the cube is central or theirs
        }
    }

    dropCube(player, by) {
        const c = this.cubes[player];
        const wasBoard = player == this.boardPlayer();
        delete c.by;

        if (by == 'box') {
            // The player refuses the Box: they pay now (rule 19) and are out of this game
            c.status = 'dropped';
            this.pay(player, -c.level);
            // A Captain who drops goes to the bottom (rule 16); an Acting Captain keeps their place (rule 17)
            if (player == this.captain) this.rotation = [...this.rotation.filter(p => p != player), player];
            if (!this.boardPlayer()) this.finishGame('box', null);
            return;
        }

        // The Box refuses a team member: the Box pays them now and they are out of this game.
        // The game carries on; if they were playing the board, the next player in line is Acting Captain.
        c.status = 'dropped';
        this.pay(player, c.level);
        // The Box dropping the Captain counts as the Captain beating the Box: whatever happens in the
        // rest of the game, the Captain is the next Box (see finishGame)
        if (wasBoard && player == this.captain) this.captainBeatBox = true;
        if (!this.boardPlayer()) this.finishGame('box', null);
    }

    // ---- connections ----

    async fetch(request) {
        const name = new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "";

        if (name.toLowerCase() === "newgame") {
            this.newSession();
            this.save();
            this.broadcast();
            return new Response("New game: " + this.rotation.join(", "));
        }

        const player = PLAYERS.find(p => p.toLowerCase() === name.toLowerCase());
        const [client, server] = Object.values(new WebSocketPair());

        // Hibernation API: the runtime holds the socket and calls webSocketMessage/webSocketClose,
        // so this object can be evicted from memory between messages without dropping the connection.
        this.ctx.acceptWebSocket(server);
        const info = { name: player };
        this.sessions.set(server, info);
        server.serializeAttachment(info);   // survives hibernation (restored in the constructor)

        this.join(player);
        this.save();
        this.broadcast();
        return new Response(null, { status: 101, webSocket: client });
    }

    async webSocketMessage(ws, message) {
        const info = this.sessions.get(ws);
        if (!info) return;

        let msg;
        try { msg = JSON.parse(message); } catch (err) { return; }   // ignore non-JSON

        // Who is acting always comes from the socket's login name, never from the client.
        const name = info.name, role = this.roleOf(name);
        switch (msg.action) {
            case 'roll': this.roll(role); break;
            case 'pickup': this.pickup(role); break;
            case 'reset': this.reset(role); break;
            case 'move': this.move(name, role, parseInt(msg.pos), parseInt(msg.lowDiceFirst)); break;
            case 'cube': this.cube(name, String(msg.player), !!msg.drop); break;
            default: return;
        }
        this.save();
        this.broadcast();
    }

    async webSocketClose(ws, code, reason, wasClean) {
        this.closeSession(ws);
    }

    async webSocketError(ws, error) {
        this.closeSession(ws);
    }

    closeSession(ws) {
        this.sessions.delete(ws);
        this.broadcast();
        try {
            ws.close(1000, "Durable Object is closing WebSocket");
        } catch (err) {
            // already closed
        }
    }

    // Send every connected player the game, in the layout the page reads (cube arrays in rotation order, Captain first).
    broadcast() {
        // a player without a cube joined during this game and is waiting for the next one
        const team = this.rotation.slice(1).map(p => this.cubes[p] || { level: 1, owner: 0, status: 'waiting' });
        const game = Object.assign({}, this.currentgame, {
            rotation: this.rotation,
            cube_level: team.map(c => c.level),
            cube_owner: team.map(c => c.owner),
            cube_status: team.map(c => c.status),
            score: this.score,
        });
        const common = {
            game, board_player: this.boardPlayer(), captain: this.captain,
            connected: this.connectedNames(),
        };
        this.sessions.forEach((info, ws) => {
            try {
                ws.send(JSON.stringify(Object.assign({ you: { name: info.name, role: this.roleOf(info.name) } }, common)));
            } catch (err) {
                console.error("send failed", err);
            }
        });
    }

    // ---- board actions (ports of the Express POST handlers) ----

    // Only the Box and the Captain (or Acting Captain) play the board, each on their own turn.
    // Either of them may make the opening roll. The rest of the team only have their cubes.
    mayPlay(role) {
        const turn = this.currentgame.turn;
        return (role == 'box' || role == 'captain') && (turn == '' || turn == role);
    }

    roll(role) {
        if (!this.mayPlay(role)) return;
        // no roll while a double is waiting for an answer (rule 10), and not without a Box and a team
        if (this.currentgame.dice != null) return;
        if (Object.values(this.cubes).some(c => c.status == 'offered')) return;
        if (!this.box() || !this.boardPlayer()) return;

        const startgame = this.startgame;
        if (this.currentgame.turn == "") {
            if (getRandomInt(2)) startgame.turn = 'box';
            else startgame.turn = 'captain';
            startgame.dice = [0, 0];
            while (startgame.dice[0] == startgame.dice[1]) {
                startgame.dice[0] = getRandomInt(6) + 1;
                startgame.dice[1] = getRandomInt(6) + 1;
            }
        }
        else {
            startgame.dice = [getRandomInt(6) + 1, getRandomInt(6) + 1];
        }
        startgame.dice.sort(compare);
        this.currentgame = copy(startgame);
        this.validmoves = possibleMoves(startgame);

        console.log(role + ' roll', JSON.stringify(this.currentgame));
    }

    pickup(role) {
        if (this.currentgame.dice == null || !this.mayPlay(role)) return;
        if (!checkComplete(this.validmoves, this.currentgame.clicks)) return;

        const startgame = this.currentgame;
        startgame.dice = null;
        startgame.lowDiceFirst = 0;
        startgame.clicks = [];
        if (this.gameOver(startgame.board)) return;
        if (canOpponentMove(startgame)) {
            if (startgame.turn == "box") startgame.turn = "captain";
            else if (startgame.turn == "captain") startgame.turn = "box";
        }
        this.startgame = startgame;
        this.currentgame = copy(startgame);
        console.log(role + ' pickup', JSON.stringify(this.currentgame));
    }

    // All 15 off: score every cube still in, then rotate and start the next game.
    // The board is from the Captain's side: positive = team, Box's bar = 0, team's bar = 25, team home 1-6.
    gameOver(board) {
        const teamOff = 15 - board.reduce((a, x) => x > 0 ? a + x : a, 0);
        const boxOff = 15 - board.reduce((a, x) => x < 0 ? a - x : a, 0);
        if (teamOff < 15 && boxOff < 15) return false;

        const winner = teamOff == 15 ? 'team' : 'box';
        const loserOff = winner == 'team' ? boxOff : teamOff;
        const backgammon = winner == 'team' ? board.slice(0, 7).some(x => x < 0) : board.slice(19).some(x => x > 0);
        const mult = loserOff > 0 ? 1 : backgammon ? 3 : 2;

        const board_player = this.boardPlayer();
        this.rotation.slice(1).filter(p => this.active(p)).forEach(p => {
            const c = this.cubes[p];
            const value = c.level * (c.level > 1 ? mult : 1);   // no gammons on a cube still on 64 (rule 11)
            this.pay(p, winner == 'team' ? value : -value);
        });
        this.finishGame(winner, board_player);
        return true;
    }

    reset(role) {
        if (!this.mayPlay(role)) return;
        this.currentgame = copy(this.startgame);
        console.log(role + ' reset', JSON.stringify(this.currentgame));
    }

    move(name, role, pos, lowDiceFirst) {
        const game = this.currentgame;
        if (game.dice == null || isNaN(pos) || !this.mayPlay(role)) return;

        let diceindex = 0;
        if (game.dice[0] != game.dice[1]) {
            if (game.clicks.length == 0) diceindex = lowDiceFirst ? 1 : 0;
            else diceindex = game.lowDiceFirst == 1 ? 0 : 1;
        }
        const move = game.dice[diceindex];

        if (game.turn == "box") game.board = game.board.reverse().map(x => -x);

        if (game.board[pos] > 0 && checkValid(this.validmoves, game.clicks, pos, move)) {
            if (game.board[25] == 0 || pos == 25) { // if piece on bar move first
                if (pos > move) {
                    if (game.board[pos - move] >= 0) {
                        game.board[pos]--;
                        game.board[pos - move]++;
                        if (game.clicks.length == 0 && lowDiceFirst) game.lowDiceFirst = 1;
                        game.clicks.push([pos, pos - move, false]);
                    }
                    else if (game.board[pos - move] == -1) {
                        game.board[pos]--;
                        game.board[pos - move] = 1;
                        game.board[0]--;
                        if (game.clicks.length == 0 && lowDiceFirst) game.lowDiceFirst = 1;
                        game.clicks.push([pos, pos - move, true]);
                    }
                }
                else if (pos <= move) {  // Bearing off
                    if (pos == move && Math.max(...game.board.slice(7)) == 0) {
                        game.board[pos]--;
                        if (game.clicks.length == 0 && lowDiceFirst) game.lowDiceFirst = 1;
                        game.clicks.push([pos, 0, false]);
                    }
                    else if (pos < move && Math.max(...game.board.slice(pos + 1)) == 0) {
                        game.board[pos]--;
                        if (game.clicks.length == 0 && lowDiceFirst) game.lowDiceFirst = 1;
                        game.clicks.push([pos, 0, false]);
                    }
                }
                console.log(name + ' move', JSON.stringify(game));
            }
        }

        if (game.turn == "box") game.board = game.board.reverse().map(x => -x);

        // the 15th checker off ends the game at once: no pickup needed, the next game starts
        this.gameOver(game.board);
    }
}
