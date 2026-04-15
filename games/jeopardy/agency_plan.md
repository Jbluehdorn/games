# Jeopardy

## Overview
I want to create a synchronizable game of jeopardy that reads questions from a json file and then runs a full game of jeopardy. The host can share the game board for others to see and players can join on their device to buzz in and keep track of their score.

## Questions JSON Format

```
{
    "title": "Sample Jeopardy Game!",
    "categories": [
        {
            "title": "Potent Potables",
            "questions": {
                "100": {
                    "question": "This Shakesperean character said 'To be or not to be'",
                    "answer": "Who is Hamlet?"
                },
                "200": {...},
                "300": {...},
                "400": {...},
                "500" : {...}
            }
        }
    ],
    "final_jeopardy": {
        "category": "Famous authors",
        "question": "Despite spending his days in rainy Seattle, Frank Herbet wrote this popular desert planet sci-fi",
        "answer": "Dune"
    }
}
```

## Host 

The host should open up an electron App that is not resizable and will be used to show the gameboard

### Pages

1. Config page
    - Shows a list of game name options based on all the JSON config files found in the local directory
    - Host selects a game name and clicks a bit that says start game
2. Lobby page
    - Displays a link that users can go to to join the game
        - ex. "http://192.168.208.1/join"
        - This link should also have a button to copy to clipboard so the host can easily share it
    - Displays all the people who have currently joined (max 5 players)
    - A start game button that goes to the main game board once everyone's in
3. Game board
    - Jeopardy board that the host can use to maneuver around and gives questions
    - Displays a card for each player along with their current score
    - When we see a question, players will buzz in with their device and the player who buzzes in first will have their name card light up and a buzz sound made 
    - After we reveal the answer, the host sees a list of names and can click once to say they got it right (name card turns green) or twice to say they got it wrong (name card turns red) and then points are added or subtracted accordingly
    - Once all the questions have been asked, the host can click a button to go to final jeopardy
4. Final Jeopardy lobby
    - Displays the final jeopardy category and allows the users to enter their wagers
    - Once all wagers are placed, a button appears to the host to go to final jeopardy
5. Final Jeopardy question
    - On this page, the jeopardy song should play on loop until we go to the next page
    - We show the final jeopardy question and allow the players to enter their answers
    - Once all the answers are in, we have a button to move to the next page
6. Final Jeopardy results
    - Host goes one by one through each players' answer and can choose if they were correct or not, we see how much they wagered, then we see that added or subtracted from their points, and the host can move to the next player
7. Game results
    - Finally we get to a page that shows who won and what the final scores were 
    - Host can choose to play again which resets everything and goes back to the config page

## Player

The player should be able to join with the link provided by the host and use their device as a controller for the game

### Pages

1. Join game page
    - Shows an input for name 
    - Once the name has a value they can click "Join Game" to enter the lobby
2. Waiting Lobby
    - While the player waits, they just have something that says "Please wait for host to start the game" 
    - Shows their name with a pencil icon next to it allowing them to edit their name before the game starts should they desire
3. Game remote
    - While the game is played, they have their name and score displayed at the top of their screen at all times
    - There is also a large circular button that they can use to "buzz in" when there is an active question
4. Final Jeopardy wager
    - In the final jeopardy wager they will see how many points they have and an input to select how many points they want to wager
    - Once they've decided they can press a "Place your wager" button 
5. Final Jeopardy question
    - This page will display the final jeopardy question and a text input for the player's answer
6. Final Jeopardy results
    - For the rest of the game, the players will see their name/score at the top, the question, their answer, and their wager 