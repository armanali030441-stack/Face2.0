export type RoomParticipant = {
  identity: string;
  token: string;
  url: string;
};

export interface RealtimeRoomAdapter {
  createParticipant(input: {
    roomId: string;
    userId: string;
    displayName: string;
  }): Promise<RoomParticipant>;
  closeRoom(roomId: string): Promise<void>;
}
