Word count: 228 words (full version), 77 words (30-second version)

# Full version

Imagine four traffic lights in a city. Each one is run by its own program. They must work together. How should they talk?

A normal web request is like sending a letter. You write, you wait, you get one reply. gRPC is more like a phone call. The line stays open, and both sides can speak. They also agree first on what every message looks like. That agreement is one small file.

In my project, four intersections talk to one coordinator. They send vehicle counts, and it sends back signal plans. So a busy road gets more green time. And when an ambulance comes, it opens a green path through the city. The traffic here is simulated.

Now the important part. I kill the coordinator. This is a real crash. For three seconds, the signals wait. Then each one uses its own simple timer. It is not as smart, but it is safe. Two crossing roads are never green together. I start the coordinator again, and all four come back on their own.

With many servers, there is a trap. gRPC keeps one connection open for a long time. So if you add new servers, they may get no work. You have to share the calls, not the connections.

What did I learn? Being fast is nice. But first, decide what happens when the other side goes silent.

# 30-second version

Four traffic lights, four programs. How should they talk? I used gRPC. It is like a phone call: the line stays open, and both sides can speak.

One coordinator gives busy roads more green time. Now I kill it. After three seconds of silence, every signal uses its own safe timer. Crossing roads are never green together. I start it again, and they all come back.

My lesson: decide what happens when the other side goes silent.
