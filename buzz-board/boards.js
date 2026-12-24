// Ready-made boards. Each clue: [value, clue, answer, ...accepted alternates]
window.BB_BOARDS = [
  {
    name: "Board 1: Bollywood, memes, music and more",
    cats: [
      { name: "Bollywood", clues: [
        [200, "Raj and Simran's famous train-platform ending comes from this 1995 film, usually shortened to four letters", "DDLJ", "Dilwale Dulhania Le Jayenge", "dilwale dulhania"],
        [400, "'Kitne aadmi the?' asks Gabbar Singh in this 1975 classic", "Sholay"],
        [600, "Aamir Khan plays a wrestling coach who trains his daughters in this 2016 film", "Dangal"],
        [800, "This 2009 film about three engineering students gave us 'All Izz Well'", "3 Idiots", "three idiots"],
        [1000, "This director made Bajirao Mastani, Padmaavat and Gangubai Kathiawadi", "Sanjay Leela Bhansali", "bhansali", "sanjay bhansali", "slb"],
      ]},
      { name: "Internet & Memes", clues: [
        [200, "In this stock-photo meme, a man walking with his girlfriend turns to check out another woman", "Distracted Boyfriend", "distracted boyfriend meme"],
        [400, "Tricking someone into opening Rick Astley's 'Never Gonna Give You Up' is called this", "Rickrolling", "rickroll", "rick roll", "rickrolled", "rick rolling"],
        [600, "This Shiba Inu meme dog inspired a cryptocurrency", "Doge", "dogecoin", "kabosu"],
        [800, "'Binod' blew up in 2020 after viewers spammed the name in the comments of this YouTube channel's video", "Slayy Point", "slayypoint", "slay point"],
        [1000, "The word 'meme' was coined in this scientist's 1976 book 'The Selfish Gene'", "Richard Dawkins", "dawkins"],
      ]},
      { name: "Music", clues: [
        [200, "'Dynamite' was this Korean group's first song sung entirely in English", "BTS", "bangtan boys"],
        [400, "A.R. Rahman won two Oscars for this 2008 film, including one for the song 'Jai Ho'", "Slumdog Millionaire"],
        [600, "This singer's Eras Tour became the highest-grossing concert tour of all time", "Taylor Swift", "taylor", "swift"],
        [800, "Diljit Dosanjh became a global star singing in this language", "Punjabi"],
        [1000, "This Queen song opens with 'Is this the real life? Is this just fantasy?'", "Bohemian Rhapsody"],
      ]},
      { name: "Incredible India", clues: [
        [200, "Shah Jahan built this white marble mausoleum in Agra", "Taj Mahal", "taj"],
        [400, "This big cat is India's national animal", "Bengal tiger", "tiger", "royal bengal tiger"],
        [600, "In 2023 Chandrayaan-3 made India the first country to land near this part of the Moon", "South pole", "lunar south pole", "south pole of the moon", "south"],
        [800, "The world's tallest statue, in Gujarat, honours Sardar Vallabhbhai Patel and has this name", "Statue of Unity"],
        [1000, "In 1911 the British moved India's capital from Calcutta to this city", "Delhi", "new delhi"],
      ]},
      { name: "Movies", clues: [
        [200, "Leonardo DiCaprio yells 'I'm the king of the world!' from a ship's bow in this 1997 film", "Titanic"],
        [400, "This 2023 film about the father of the atomic bomb won Best Picture", "Oppenheimer"],
        [600, "'Why so serious?' asks this villain in The Dark Knight", "The Joker", "joker"],
        [800, "This song from RRR won the Oscar for Best Original Song", "Naatu Naatu", "naatu"],
        [1000, "This Korean film was the first non-English-language film to win Best Picture", "Parasite", "gisaengchung"],
      ]},
      { name: "Potpourri", clues: [
        [200, "A cricket team has this many players on the field", "11", "eleven"],
        [400, "This planet is called the Red Planet", "Mars"],
        [600, "Elon Musk bought this social platform in 2022 and renamed it X", "Twitter"],
        [800, "The chemical symbol Au stands for this metal", "Gold"],
        [1000, "This language has the most native speakers in the world", "Mandarin", "mandarin chinese", "chinese"],
      ]},
    ],
    final: { cat: "World Cities", q: "This city of about 15 million sits on two continents, split by the Bosphorus strait", a: ["Istanbul", "constantinople"] },
  },
  {
    name: "Board 2: Cricket, food, games and more",
    cats: [
      { name: "Sports", clues: [
        [200, "This Indian batter is nicknamed the 'Master Blaster'", "Sachin Tendulkar", "sachin", "tendulkar"],
        [400, "India won the 2024 T20 World Cup by beating this team in the final", "South Africa"],
        [600, "This Indian javelin thrower won gold at the Tokyo Olympics", "Neeraj Chopra", "neeraj", "chopra"],
        [800, "Lionel Messi finally won the FIFA World Cup in this year", "2022"],
        [1000, "Along with Mumbai Indians, this IPL team has won the title five times", "Chennai Super Kings", "csk", "chennai"],
      ]},
      { name: "Food", clues: [
        [200, "Hyderabad is famous for this layered rice dish cooked 'dum' style", "Biryani", "hyderabadi biryani", "dum biryani", "biriyani"],
        [400, "This fruit is the main ingredient in guacamole", "Avocado"],
        [600, "This Italian coffee dessert's name means 'pick me up'", "Tiramisu"],
        [800, "Vada pav is the iconic street food of this city", "Mumbai", "bombay"],
        [1000, "Taken from crocus flowers, this is the world's most expensive spice by weight", "Saffron", "kesar"],
      ]},
      { name: "Video Games", clues: [
        [200, "Luigi is this famous plumber's brother", "Mario", "super mario"],
        [400, "This block-building game is the best-selling video game of all time", "Minecraft"],
        [600, "In this battle royale, players jump out of a 'Battle Bus'", "Fortnite"],
        [800, "BGMI is the Indian version of this battle royale mobile game", "PUBG Mobile", "pubg", "playerunknowns battlegrounds"],
        [1000, "Players roam the city of Los Santos in this 2013 Rockstar game", "Grand Theft Auto V", "gta 5", "gta v", "gta", "grand theft auto 5", "grand theft auto"],
      ]},
      { name: "Science", clues: [
        [200, "H2O is the chemical formula for this", "Water"],
        [400, "This force keeps your feet on the ground", "Gravity"],
        [600, "This is the hardest natural substance", "Diamond"],
        [800, "This part of a cell is known as its 'powerhouse'", "Mitochondria", "mitochondrion"],
        [1000, "This Indian physicist won the 1930 Nobel Prize for his work on the scattering of light", "C.V. Raman", "raman", "cv raman", "c v raman", "chandrasekhara venkata raman"],
      ]},
      { name: "World Geography", clues: [
        [200, "This is the largest ocean on Earth", "Pacific", "pacific ocean"],
        [400, "This European country is shaped like a boot", "Italy"],
        [600, "Canberra is the capital of this country", "Australia"],
        [800, "This is the longest river in Africa", "Nile", "nile river", "river nile"],
        [1000, "This small kingdom is completely surrounded by South Africa", "Lesotho"],
      ]},
      { name: "TV Shows", clues: [
        [200, "Chemistry teacher Walter White turns to cooking meth in this show", "Breaking Bad"],
        [400, "Ross, Rachel, Monica, Chandler, Joey and Phoebe star in this sitcom", "Friends"],
        [600, "The Upside Down threatens Hawkins, Indiana in this Netflix show", "Stranger Things"],
        [800, "This Indian web series follows students preparing for IIT-JEE in a Rajasthan coaching town", "Kota Factory"],
        [1000, "'Winter is coming' is the motto of House Stark in this show", "Game of Thrones", "got"],
      ]},
    ],
    final: { cat: "Space", q: "In 2012 this became the first human-made object to reach interstellar space", a: ["Voyager 1", "voyager", "voyager one"] },
  },
];
