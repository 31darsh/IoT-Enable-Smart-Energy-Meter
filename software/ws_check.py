import asyncio
import websockets

async def test():
    try:
        uri = "ws://localhost:8000/ws/client"
        async with websockets.connect(uri) as ws:
            print("Connected to", uri)
            await ws.close()
    except Exception as e:
        print("Error:", e)

if __name__ == '__main__':
    asyncio.run(test())
