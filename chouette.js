var express = require('express');
var SSE = require('express-sse');
var path = require('path');

bearingOff = function(board){
    for (i = 25; i > 6; i--){
        if (board[i] > 0) return false;
    }
    return true;
}

applyMoves = function(board,partmove){
    var newboard = Object.assign([], board);
    partmove.forEach( move => {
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

possibleMoveItem = function(board,die){
    move = [];

    if (board[25] > 0) {
        if (board[25 - die] >= -1) move.push([25,25-die])
    }
    else if (bearingOff(board)){
        var canBearOffSmaller = true;
        if (board[die] > 0) {
            move.push([die,0]);
            canBearOffSmaller = false;
        }
        for (i = die + 1; i <= 6; i++) {
            if (board[i] > 0) canBearOffSmaller = false;
            if (board[i] > 0 && board[i - die] >= -1)  move.push([i,i-die]);
        }
        if (canBearOffSmaller){
            for (i = die - 1; i > 0; i--) {
                if (board[i] >= 1) {
                    move.push([i,0]);
                    break;
                } 
            }
        }
    }
    else {
        for (i = 24; i > 0; i--) {
            if (i - die > 0) {
                if (board[i] > 0 && board[i - die] >= -1)  move.push([i,i-die]);
            }
        }
    }
    return move;
}

addPossibleMoves = function(board,partmoves,die){
    newMoves = [];
    if (partmoves.length == 0){
        newMoveItems = possibleMoveItem(board,die);
        newMoveItems.forEach( item => {
            newMoves.push([item])
        })
    }
    else {
        partmoves.forEach(partmove => {
            partmovecopy = JSON.parse(JSON.stringify(partmove))
            newMoves.push(partmovecopy)

            newboard = applyMoves(board,partmove);
            newMoveItems = possibleMoveItem(newboard,die);

            newMoveItems.forEach( item => {
                partmovecopy = JSON.parse(JSON.stringify(partmove))
                partmovecopy.push(item)
                newMoves.push(partmovecopy)
            })
        })
    }

    return newMoves;
}

canOpponentMove = function(game){
    var board;
    if (game.turn == "box") {
        board = JSON.parse(JSON.stringify(game.board));
    }
    else if (currentgame.turn == "captain") {
        board = JSON.parse(JSON.stringify(game.board));  
        board = board.reverse().map(x => -x);   
    }

    canmove = false;
    for (die = 1; die <= 6; die++){
        if (possibleMoveItem(board,die).length > 0) canmove = true;
    }
    return canmove;
}

possibleMoves = function(game){
    var board;
    if (game.turn == "box") {
        board = JSON.parse(JSON.stringify(game.board));
        board = board.reverse().map(x => -x);   
    }
    else if (currentgame.turn == "captain") {
        board = JSON.parse(JSON.stringify(game.board));  
    }

    if (game.dice[0] != game.dice[1]){
        h = addPossibleMoves(board,[],game.dice[0]);
        highfirst = addPossibleMoves(board, h, game.dice[1])
        var maxhighmoves = 0;
        maxhighmoves = highfirst.map(x => x.length).reduce((m,x) => Math.max(m,x), 0);
        highfirst = highfirst.filter(x => x.length == maxhighmoves);


        l = addPossibleMoves(board,[],game.dice[1]);
        lowfirst = addPossibleMoves(board, l, game.dice[0])
        var maxlowmoves = 0;
        maxlowmoves = lowfirst.map(x => x.length).reduce((m,x) => Math.max(m,x), 0);
        lowfirst = lowfirst.filter(x => x.length == maxlowmoves);

        if (maxhighmoves == 2 && maxlowmoves == 2){
            return highfirst.concat(lowfirst).map(x => JSON.stringify(x))
        }
        else if (maxhighmoves == 1 && maxlowmoves == 1){
            return highfirst.map(x => JSON.stringify(x))
        }
        else if (maxhighmoves > maxlowmoves){
            return highfirst.map(x => JSON.stringify(x))
        }
        else if (maxlowmoves > maxhighmoves){
            return lowfirst.map(x => JSON.stringify(x))
        } 
        else return []      
    } 
    else {
        first = addPossibleMoves(board,[],game.dice[0]);
        second = addPossibleMoves(board,first,game.dice[0]);
        third = addPossibleMoves(board,second,game.dice[0]);
        fourth = addPossibleMoves(board,third,game.dice[0]);

        var maxmoves = 0;
        maxmoves = fourth.map(x => x.length).reduce((m,x) => Math.max(m,x), 0);
        return fourth.filter(x => x.length == maxmoves).map(x => JSON.stringify(x));
    } 
}

checkValid = function(moves,clicks,pos,move) {
    var partialMove = JSON.stringify(clicks.map(([a,b,c]) => [a,b]).concat([[pos,Math.max(pos-move,0)]]));

    valid = false;
    moves.forEach( (validMove) => {
        if (validMove.startsWith(partialMove.substring(0,partialMove.length-1))) valid = true;
    })
    return valid;
}

checkComplete = function(moves,clicks) {
    if (moves.length === 0 && clicks.length === 0) return true;

    var partialMove = JSON.stringify(clicks.map(([a,b,c]) => [a,b]));

    complete = false;
    moves.forEach( (validMove) => {
        if (validMove == partialMove) complete = true;
    })
    return complete;
}

var app = express();
var sse = new SSE();

app.use('/scripts', express.static("scripts"));
app.use('/img', express.static(path.join(__dirname, 'boardgraphics/img')));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.get('/', function (req, res) {
    res.sendFile(path.join(__dirname + '/chouette.html'));
})

app.get('/graphics', function (req, res) {
    res.sendFile(path.join(__dirname + '/chouettegraphics.html'));
})

app.get('/stream',sse.init)

var server = app.listen(8081, function () {
    var port = server.address().port;
    console.log("Game listening at http://127.0.0.1:%s", port);
})

sendGame = function(game){
    sse.updateInit([game]);
    sse.send(game);
}

function getRandomInt(max) {
    return Math.floor(Math.random() * max);
}

function compare(a, b) {
    if (a>b) return -1;
    if (a<b) return 1;
    return 0;
}

// board: [0,-2,0,0,0,0,5,0,3,0,0,0,-5,5,0,0,0,-3,0,-5,0,0,0,0,2,0],
// board: [0,-1,-1,-1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,0],


initgame = {board: [0,-2,0,0,0,0,5,0,3,0,0,0,-5,5,0,0,0,-3,0,-5,0,0,0,0,2,0],turn: "",dice: null,lowDiceFirst: 0,clicks: []}
//initgame = {"board":[0,0,0,1,2,0,3,0,3,3,0,0,0,0,0,0,0,0,2,-3,-2,-3,-3,-2,-2,1],"turn":"box","dice":null,"lowDiceFirst":0,"clicks":[]}

let validmoves = [];

let startgame = JSON.parse(JSON.stringify(initgame));
let currentgame = JSON.parse(JSON.stringify(initgame));
sendGame(currentgame);

app.post('/roll',function (req, res) {
    if (currentgame.turn == "") {

        if (getRandomInt(2)) startgame.turn = 'box';
        else  startgame.turn = 'captain';
        startgame.dice = [0,0];
        while (startgame.dice[0] == startgame.dice[1]){
            startgame.dice[0] = getRandomInt(6) + 1;
            startgame.dice[1] = getRandomInt(6) + 1;
        }
        startgame.dice.sort(compare);
        currentgame = JSON.parse(JSON.stringify(startgame));       
    }
    else {
        startgame.dice = [0,0];
        startgame.dice[0] = getRandomInt(6) + 1;
        startgame.dice[1] = getRandomInt(6) + 1;
        startgame.dice.sort(compare);
        currentgame = JSON.parse(JSON.stringify(startgame));
    }

    validmoves = possibleMoves(startgame);
    
    console.log(req.body.view + ' roll');
    console.log(JSON.stringify(currentgame));
    console.log('validmoves: '+JSON.stringify(validmoves));

    sendGame(currentgame);    
    res.send('OK');
});

app.post('/pickup',function (req, res) {

    if (checkComplete(validmoves, currentgame.clicks)){
        if (req.body.view == startgame.turn){
            startgame = currentgame;
            startgame.dice = null;
            startgame.lowDiceFirst = 0;
            startgame.clicks = [];
            if (canOpponentMove(startgame)) {
                if (startgame.turn == "box") startgame.turn = "captain"; 
                else if (startgame.turn == "captain") startgame.turn = "box";
            }
            currentgame = JSON.parse(JSON.stringify(startgame));
        }
    
        console.log(req.body.view + ' pickup');
        console.log(JSON.stringify(currentgame));
    
        sendGame(currentgame);
        res.send('OK');
    }
});

app.post('/reset',function (req, res) {
    console.log('reset');
    currentgame = JSON.parse(JSON.stringify(startgame));

    console.log(req.body.view + ' reset');
    console.log(JSON.stringify(currentgame));

    sendGame(currentgame);
    res.send('OK');
});

app.post('/move',function (req, res) {

    var pos = parseInt(req.body.pos);
    var lowDiceFirst = parseInt(req.body.lowDiceFirst);

    var validplayer = (req.body.view == currentgame.turn) || ((req.body.view == 'crew') && (currentgame.turn == 'captain'));

    var diceindex = 0;
    if (currentgame.dice[0] != currentgame.dice[1]){
        if (currentgame.clicks.length == 0){
            diceindex = lowDiceFirst;
        }
        else {
            if (currentgame.lowDiceFirst == 1) diceindex = 0;
            else diceindex = 1;
        }
    }
    move = currentgame.dice[diceindex];

    if (currentgame.turn == "box") currentgame.board = currentgame.board.reverse().map(x => -x);

    if (validplayer && currentgame.board[pos] > 0 && checkValid(validmoves, currentgame.clicks, pos, move)){

          if (currentgame.board[25] == 0 || pos == 25) { // if piece on bar move first
            if (pos > move) {
                if (currentgame.board[pos - move] >= 0){
                    currentgame.board[pos]--;
                    currentgame.board[pos - move]++;
        
                    if (currentgame.clicks.length == 0 && lowDiceFirst) currentgame.lowDiceFirst = 1;
                    currentgame.clicks.push([pos, pos - move, false]);
                }
                else if (currentgame.board[pos - move] == -1){
                    currentgame.board[pos]--;
                    currentgame.board[pos - move] = 1;
                    currentgame.board[0]--;
        
                    if (currentgame.clicks.length == 0 && lowDiceFirst) currentgame.lowDiceFirst = 1;
                    currentgame.clicks.push([pos, pos - move, true]);
                } 
            }
            else if (pos <= move) {  // Bearing off
                if (pos == move && Math.max(...currentgame.board.slice(7)) == 0) {
                    currentgame.board[pos]--;
                    if (currentgame.clicks.length == 0 && lowDiceFirst) currentgame.lowDiceFirst = 1;
                    currentgame.clicks.push([pos, 0, false]);
                }
                else if (pos < move && Math.max(...currentgame.board.slice(pos + 1)) == 0){
                    currentgame.board[pos]--;
                    if (currentgame.clicks.length == 0 && lowDiceFirst) currentgame.lowDiceFirst = 1;
                    currentgame.clicks.push([pos, 0, false]);
                }
            }

            console.log(req.body.view + ' move');
            console.log(JSON.stringify(currentgame));           

        } 

    }

    if (currentgame.turn == "box") currentgame.board = currentgame.board.reverse().map(x => -x);    

    sendGame(currentgame);
    res.send('OK');
})  




