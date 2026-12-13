from collections import Counter

import pytest

from app.evaluation.blinding import (
    DisplayPreference as D,
)
from app.evaluation.blinding import (
    Side,
    draw_presented_order,
    side_for_slot,
    slot_for_side,
    to_canonical,
    to_display,
)
from app.models.enums import Preference as P
from app.models.enums import PresentedOrder as O
from app.models.enums import ResponseSlot as S


@pytest.mark.parametrize(
    ("order", "choice", "expected"),
    [
        (O.AB, D.LEFT_BETTER, P.A_BETTER),
        (O.AB, D.RIGHT_BETTER, P.B_BETTER),
        (O.BA, D.LEFT_BETTER, P.B_BETTER),
        (O.BA, D.RIGHT_BETTER, P.A_BETTER),
        (O.BA, D.BOTH_GOOD, P.BOTH_GOOD),
        (O.BA, D.BOTH_POOR, P.BOTH_POOR),
        (O.AB, D.CANNOT_DETERMINE, P.CANNOT_DETERMINE),
    ],
)
def test_display_choice_maps_to_canonical(order, choice, expected):
    assert to_canonical(order, choice) is expected


@pytest.mark.parametrize("order", list(O))
@pytest.mark.parametrize("choice", list(D))
def test_mapping_round_trips(order, choice):
    assert to_display(order, to_canonical(order, choice)) is choice


def test_slot_side_mapping():
    assert slot_for_side(O.BA, Side.LEFT) is S.B
    assert slot_for_side(O.BA, Side.RIGHT) is S.A
    assert side_for_slot(O.BA, S.A) is Side.RIGHT
    assert side_for_slot(O.AB, S.A) is Side.LEFT


def test_non_blind_projects_always_show_a_on_the_left():
    assert {draw_presented_order(blind_mode=False) for _ in range(50)} == {O.AB}


def test_blind_order_uses_both_orders_roughly_evenly():
    counts = Counter(draw_presented_order(blind_mode=True) for _ in range(2000))
    # P(either count outside 850..1150) for a fair coin is < 1e-11.
    assert 850 < counts[O.AB] < 1150
