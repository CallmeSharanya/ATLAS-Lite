export type StoryPoint = [number, number, number];
export type StoryLabel = "documented" | "oral_tradition" | "unverified";

export type Story = {
  id: string;
  label: StoryLabel;
  title: string;
  text: string;
  position: StoryPoint;
  view: "mesh" | "panorama";
  source?: string;
  audioType?: string;
};

export type StoryControls = {
  pins: Story[];
  placing: boolean;
  onPlace: (point: StoryPoint) => void;
  onOpen: (id: string) => void;
};
