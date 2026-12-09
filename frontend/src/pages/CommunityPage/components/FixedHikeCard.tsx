import { Icon } from '../../../components/common/Icon'

type Props = {
  mountainName: string
  courseName?: string
  loading: boolean
}

export function FixedHikeCard({ mountainName, courseName, loading }: Props) {
  if (loading) return <div className="community-fixed-hike-card community-fixed-hike-card--skeleton" role="status" aria-label="등산한 코스를 불러오는 중이에요">
    <span className="community-fixed-hike-card__icon-placeholder" aria-hidden="true" />
    <span className="community-fixed-hike-card__text-placeholder" aria-hidden="true" />
  </div>
  if (!courseName) return null
  return <div className="community-fixed-hike-card">
    <Icon name="Mountain" size={20} color="currentColor" />
    <strong>{mountainName} · {courseName}</strong>
  </div>
}
