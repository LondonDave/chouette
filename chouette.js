import { DurableObject } from "cloudflare:workers";

// Players in fixed order: first is Box, second is Captain, the rest are Crew.
const PLAYERS = ['Andy', 'Chris', 'Dave', 'Nick'];

function roleOf(name) {
    const i = PLAYERS.findIndex(p => p.toLowerCase() === String(name).toLowerCase());
    if (i === 0) return 'box';
    if (i === 1) return 'captain';
    return 'crew';
}

// Worker
export default {
    async fetch(request, env, ctx) {
        const path = new URL(request.url).pathname.toLowerCase();
        // All requests go to the same Durable Object instance, so everyone shares one game.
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

// ---- Durable Object: holds the one shared game and every player's WebSocket ----
export class ChouetteServer extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        // Rebuild the session map from sockets the runtime kept open while this object hibernated.
        this.sessions = new Map();
        for (const ws of this.ctx.getWebSockets()) {
            const info = ws.deserializeAttachment();
            if (info) this.sessions.set(ws, info);
        }

        // startgame: the position at the start of the current turn (what /reset goes back to)
        // currentgame: startgame plus the moves clicked so far this turn
        const saved = this.ctx.storage.kv.get("state");
        if (saved) {
            this.startgame = saved.startgame;
            this.currentgame = saved.currentgame;
            this.validmoves = saved.validmoves;
        }
        else this.newGame();
    }

    newGame() {
        this.startgame = copy(initgame);
        this.currentgame = copy(initgame);
        this.validmoves = [];
    }

    save() {
        this.ctx.storage.kv.put("state", {
            startgame: this.startgame,
            currentgame: this.currentgame,
            validmoves: this.validmoves,
        });
    }

    async fetch(request) {
        const name = new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "";

        if (name.toLowerCase() === "newgame") {
            this.newGame();
            this.save();
            this.broadcast();
            return new Response("New game");
        }

        const player = PLAYERS.find(p => p.toLowerCase() === name.toLowerCase());
        const [client, server] = Object.values(new WebSocketPair());

        // Hibernation API: the runtime holds the socket and calls webSocketMessage/webSocketClose,
        // so this object can be evicted from memory between messages without dropping the connection.
        this.ctx.acceptWebSocket(server);
        const info = { name: player, role: roleOf(player) };
        this.sessions.set(server, info);
        server.serializeAttachment(info);   // survives hibernation (restored in the constructor)

        this.broadcast();
        return new Response(null, { status: 101, webSocket: client });
    }

    async webSocketMessage(ws, message) {
        const info = this.sessions.get(ws);
        if (!info) return;

        let msg;
        try { msg = JSON.parse(message); } catch (err) { return; }   // ignore non-JSON

        // The role always comes from the socket's login name, never from the client.
        switch (msg.action) {
            case 'roll': this.roll(info.role); break;
            case 'pickup': this.pickup(info.role); break;
            case 'reset': this.reset(info.role); break;
            case 'move': this.move(info.role, parseInt(msg.pos), parseInt(msg.lowDiceFirst)); break;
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

    // Send every connected player the game, who they are and who is connected.
    broadcast() {
        const connected = [...new Set([...this.sessions.values()].map(s => s.name))];
        const roles = { box: PLAYERS[0], captain: PLAYERS[1], crew: PLAYERS.slice(2) };
        this.sessions.forEach((info, ws) => {
            try {
                ws.send(JSON.stringify({ game: this.currentgame, you: info, players: PLAYERS, roles, connected }));
            } catch (err) {
                console.error("send failed", err);
            }
        });
    }

    // ---- actions (ports of the Express POST handlers) ----

    roll(role) {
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
        if (!checkComplete(this.validmoves, this.currentgame.clicks)) return;
        if (role == this.startgame.turn) {
            const startgame = this.currentgame;
            startgame.dice = null;
            startgame.lowDiceFirst = 0;
            startgame.clicks = [];
            if (canOpponentMove(startgame)) {
                if (startgame.turn == "box") startgame.turn = "captain";
                else if (startgame.turn == "captain") startgame.turn = "box";
            }
            this.startgame = startgame;
            this.currentgame = copy(startgame);
        }
        console.log(role + ' pickup', JSON.stringify(this.currentgame));
    }

    reset(role) {
        this.currentgame = copy(this.startgame);
        console.log(role + ' reset', JSON.stringify(this.currentgame));
    }

    move(role, pos, lowDiceFirst) {
        const game = this.currentgame;
        if (game.dice == null || isNaN(pos)) return;

        const validplayer = (role == game.turn) || ((role == 'crew') && (game.turn == 'captain'));

        let diceindex = 0;
        if (game.dice[0] != game.dice[1]) {
            if (game.clicks.length == 0) diceindex = lowDiceFirst ? 1 : 0;
            else diceindex = game.lowDiceFirst == 1 ? 0 : 1;
        }
        const move = game.dice[diceindex];

        if (game.turn == "box") game.board = game.board.reverse().map(x => -x);

        if (validplayer && game.board[pos] > 0 && checkValid(this.validmoves, game.clicks, pos, move)) {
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
                console.log(role + ' move', JSON.stringify(game));
            }
        }

        if (game.turn == "box") game.board = game.board.reverse().map(x => -x);
    }
}
