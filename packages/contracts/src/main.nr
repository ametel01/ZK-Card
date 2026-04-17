mod types;
mod test;

use aztec::macros::aztec;

/// ZKCard: private credit card registry on Aztec.
///
/// - Banks call `issue_card` (private) -> creates a CardNote encrypted for the holder.
/// - Holders call `prove_card_ownership` (private) -> ZK proof of card ownership, reveals only bank_id.
/// - Admin manages authorized banks in public state.
/// - `get_cards` (utility) -> local PXE read for the UI, no proof generated.
#[aztec]
pub contract ZKCard {
    use crate::types::card_note::CardNote;
    use aztec::{
        macros::{functions::{external, initializer, view}, storage::storage},
        messages::message_delivery::MessageDelivery,
        note::{
            constants::MAX_NOTES_PER_PAGE, note_getter_options::NoteGetterOptions,
            note_interface::NoteProperties, note_viewer_options::NoteViewerOptions,
        },
        protocol::{address::AztecAddress, traits::ToField},
        state_vars::{DelayedPublicMutable, Map, Owned, PrivateSet, PublicImmutable},
        utils::comparison::Comparator,
    };

    pub(crate) global BANK_AUTHORIZATION_DELAY: u64 = 1;

    #[storage]
    struct Storage<Context> {
        admin: PublicImmutable<AztecAddress, Context>,
        authorized_banks: Map<AztecAddress, DelayedPublicMutable<bool, BANK_AUTHORIZATION_DELAY, Context>, Context>,
        cards: Owned<PrivateSet<CardNote, Context>, Context>,
    }

    #[external("public")]
    #[initializer]
    fn constructor(admin: AztecAddress) {
        assert(!admin.is_zero(), "admin cannot be the zero address");
        self.storage.admin.initialize(admin);
    }

    // -------------------------------------------------------------------------
    // Admin
    // -------------------------------------------------------------------------

    #[external("public")]
    fn authorize_bank(bank: AztecAddress) {
        assert(self.storage.admin.read().eq(self.msg_sender()), "caller is not the admin");
        self.storage.authorized_banks.at(bank).schedule_value_change(true);
    }

    #[external("public")]
    fn revoke_bank(bank: AztecAddress) {
        assert(self.storage.admin.read().eq(self.msg_sender()), "caller is not the admin");
        self.storage.authorized_banks.at(bank).schedule_value_change(false);
    }

    #[external("public")]
    #[view]
    fn get_admin() -> Field {
        self.storage.admin.read().to_field()
    }

    #[external("public")]
    #[view]
    fn is_bank_authorized(bank: AztecAddress) -> bool {
        self.storage.admin.read().eq(bank)
            | self.storage.authorized_banks.at(bank).get_current_value()
    }

    // -------------------------------------------------------------------------
    // Card issuance (private)
    // -------------------------------------------------------------------------

    /// Creates a CardNote encrypted for `holder` and commits its hash to the note tree.
    /// bank_id is captured implicitly from msg_sender - not passed as argument.
    #[external("private")]
    fn issue_card(
        holder: AztecAddress,
        card_number_hash: Field,
        expiry_year: u32,
        expiry_month: u32,
        credit_limit: u64,
    ) {
        let sender = self.msg_sender();
        assert(
            self.storage.admin.read().eq(sender)
                | self.storage.authorized_banks.at(sender).get_current_value(),
            "caller is not an authorized bank",
        );

        let bank_id = sender.to_field();

        let note = CardNote { card_number_hash, bank_id, expiry_year, expiry_month, credit_limit };

        self.storage.cards.at(holder).insert(note).deliver(MessageDelivery.ONCHAIN_CONSTRAINED);
    }

    // -------------------------------------------------------------------------
    // Ownership proof (ZK)
    // -------------------------------------------------------------------------

    /// ZK proof that the caller owns a card from `required_bank_id`.
    /// Proves Merkle membership of the note hash without revealing any other fields.
    /// Returns bank_id as the sole public output. Card is NOT nullified.
    #[external("private")]
    fn prove_card_ownership(required_bank_id: Field) -> Field {
        let options = NoteGetterOptions::new()
            .select(CardNote::properties().bank_id, Comparator.EQ, required_bank_id)
            .set_limit(1);

        let notes = self.storage.cards.at(self.msg_sender()).get_notes(options);

        assert(notes.len() > 0, "no card from that bank found in your wallet");

        notes.get_unchecked(0).note.bank_id
    }

    // -------------------------------------------------------------------------
    // Utility (unconstrained, runs in PXE)
    // -------------------------------------------------------------------------

    /// Returns paginated CardNotes from the owner's local PXE database. No proof generated.
    #[external("utility")]
    unconstrained fn get_cards(
        owner: AztecAddress,
        page_index: u32,
    ) -> ([CardNote; MAX_NOTES_PER_PAGE], bool) {
        let offset = page_index * MAX_NOTES_PER_PAGE;
        let options = NoteViewerOptions::new().set_offset(offset);
        let notes = self.storage.cards.at(owner).view_notes(options);

        let zero_note = CardNote {
            card_number_hash: 0,
            bank_id: 0,
            expiry_year: 0,
            expiry_month: 0,
            credit_limit: 0,
        };
        let mut cards = [zero_note; MAX_NOTES_PER_PAGE];
        for i in 0..MAX_NOTES_PER_PAGE {
            if i < notes.len() {
                cards[i] = notes.get_unchecked(i);
            }
        }

        (cards, notes.len() == MAX_NOTES_PER_PAGE)
    }
}
