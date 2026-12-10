// 기다리는 점 넷 - 추천을 찾는 동안과 AI가 글을 쓰는 동안 함께 쓴다(styles/assign.css .asg-orbs). 움직임 줄이기에서는 그리지 않으니 글을 옆에 둔다.

interface WaitingDotsProps {
  /** 아직 기다린다 - 꺼지면 목록이 나타날 때까지 사라지는 움직임만 남는다 */
  waiting: boolean;
  label: string;
  testId?: string;
}

export function WaitingDots({ waiting, label, testId }: WaitingDotsProps) {
  return (
    <span className="asg-orbs" role="img" aria-label={label} data-waiting={waiting ? "" : undefined} data-testid={waiting ? testId : undefined}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
